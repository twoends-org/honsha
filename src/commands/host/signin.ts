// gh and git signed in as the agent (design §13, §14): what gh holds, whether git uses it, and whose identity git
// gives commits. `host setup` plans from these, `doctor` checks them.
import { CliError } from "../../lib/errors.ts";
import { programMessage, type Runner } from "../../lib/exec.ts";
import { isRecord } from "../../lib/json.ts";

export interface GhAccount {
  login: string;
  active: boolean;
  /** Whether gh could use the account's token. */
  ok: boolean;
  /** Where the token is kept: "keyring" is the OS keyring (§14). */
  tokenSource: string;
}

export const GITHUB = "github.com";

/** The accounts gh knows for github.com; empty when gh is signed in to none. */
export async function ghAccounts(run: Runner): Promise<GhAccount[]> {
  const result = await run("gh", ["auth", "status", "--json", "hosts", "--hostname", GITHUB], { timeoutMs: 60_000 });
  let value: unknown;
  try {
    value = JSON.parse(result.stdout);
  } catch {
    return [];
  }
  const list = isRecord(value) && isRecord(value["hosts"]) ? value["hosts"][GITHUB] : undefined;
  return (Array.isArray(list) ? list : []).filter(isRecord).map((entry) => ({
    login: text(entry["login"]),
    active: entry["active"] === true,
    ok: entry["state"] === "success",
    tokenSource: text(entry["tokenSource"]),
  }));
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** Whether git asks gh for github.com credentials, as `gh auth setup-git` arranges. */
export async function gitUsesGh(run: Runner): Promise<boolean> {
  const result = await run("git", ["config", "--global", "--get-all", `credential.https://${GITHUB}.helper`]);
  return result.code === 0 && /auth git-credential/.test(result.stdout);
}

/**
 * git's global identity (`have`, "" when unset) against the agent's (`want`): its login, and its noreply address with
 * its account id. Refused unless GitHub answers with the agent's login, which also validates `agent` (an input) before
 * it becomes a `git config` argument: a GitHub login never starts with a hyphen.
 */
export async function gitIdentity(run: Runner, agent: string): Promise<{ want: Record<string, string>; have: Record<string, string>; differs: boolean }> {
  const user = await run("gh", ["api", "user", "--jq", "[.id, .login] | @tsv"], { timeoutMs: 60_000 });
  const [id = "", login] = user.stdout.trim().split("\t");
  // A successful answer is not quoted, nor is `agent` before it is validated: either may name the person.
  const why = user.code === 0 ? "its answer is not the agent's login and id" : programMessage(user);
  if (user.code !== 0 || login !== agent || !/^\d{1,20}$/.test(id)) throw new CliError(`gh api user gave no account id for the agent: ${why}`);
  const want: Record<string, string> = { "user.name": agent, "user.email": `${id}+${agent}@users.noreply.github.com` };
  const have: Record<string, string> = {};
  for (const key of Object.keys(want)) {
    const result = await run("git", ["config", "--global", "--get", key]);
    // Exit 1: the key is not set.
    if (result.code !== 0 && result.code !== 1) throw new CliError(`git config --global --get ${key} failed: ${programMessage(result)}`);
    have[key] = result.stdout.trim();
  }
  return { want, have, differs: Object.entries(want).some(([key, value]) => have[key] !== value) };
}
