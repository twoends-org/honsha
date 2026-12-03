// gh and git signed in as the agent (design §13, §14): what gh holds and whether git uses it. `host setup` plans
// from these, `doctor` checks them.
import type { Runner } from "../../lib/exec.ts";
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
