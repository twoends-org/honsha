// `honsha host setup [--dry-run] [--agent <login>]` (design §4, §13, §15).
//
// Idempotent: each step looks at the host first and changes only what differs. At O1 it writes the deny rules and
// Auto-fix's allow rule into Claude Code's user settings, the timers' shim, and once gh is signed in as the agent, has
// git use gh's sign-in and commit as the agent. A token is never typed by a script: what remains for the person is
// printed as commands to run, and the exit code is 1 until nothing remains. --dry-run prints the changes, makes none.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseCommandArgs } from "../lib/command.ts";
import { CliError, EXIT, usageError } from "../lib/errors.ts";
import { programMessage, run as runProgram, type Runner } from "../lib/exec.ts";
import { isRecord, readJsonFileIfExists, writeJsonFile } from "../lib/json.ts";
import { claudeDir, hostDir } from "../lib/paths.ts";
import { addRules, ALLOW_RULES, denyRules, readSettings } from "./host/permissions.ts";
import { SHIM, shimFile } from "./host/shim.ts";
import { ghAccounts, gitIdentity, gitUsesGh, GITHUB } from "./host/signin.ts";

export const summary =
  "host setup: deny rules and Auto-fix's allow rule in Claude Code's user settings, the timers' shim, " +
  "gh and git as the agent.";

const USAGE = "usage: honsha host setup [--dry-run] [--agent <login>]";

export interface SetupOptions {
  dryRun: boolean;
  /** The agent's GitHub login; remembered in the host folder once given. */
  agent: string | undefined;
  /** Claude Code's user settings file; the Telegram token is looked for beside it. */
  settingsFile: string;
  hostDir: string;
}

export interface Change {
  /** What the change does, in a few words, with the details on the following lines. */
  says: string[];
  apply(): Promise<void> | void;
}

export async function run(args: string[]): Promise<number> {
  const [sub, ...rest] = args;
  if (sub !== "setup") throw usageError(USAGE);
  const { values } = parseCommandArgs(
    { args: rest, options: { "dry-run": { type: "boolean" }, agent: { type: "string" } } },
    USAGE,
  );
  const options = {
    dryRun: values["dry-run"] ?? false,
    agent: values.agent,
    settingsFile: path.join(claudeDir(), "settings.json"),
    hostDir: hostDir(),
  };
  return await setup(options, runProgram, (text) => process.stdout.write(text));
}

export async function setup(options: SetupOptions, runner: Runner, out: (text: string) => void): Promise<number> {
  const changes = [rulesChange(options.settingsFile), shimChange(options.hostDir)].filter(
    (change) => change !== undefined,
  );
  const signIn = await signInSteps(options, runner);
  changes.push(...signIn.changes);

  out(options.dryRun ? "honsha host setup --dry-run: nothing is written\n" : "honsha host setup\n");
  if (changes.length === 0) out("  nothing to change\n");
  for (const change of changes) {
    if (!options.dryRun) await change.apply();
    const [first = "", ...more] = change.says;
    out(`  ${options.dryRun ? "would" : "done:"} ${first}\n${more.map((line) => `      ${line}\n`).join("")}`);
  }
  if (signIn.todo.length > 0)
    out(
      `\nFor you to run (the agent's token is yours to paste):\n${signIn.todo.map((line) => `  ${line}\n`).join("")}`,
    );
  return signIn.todo.length > 0 ? EXIT.failed : EXIT.ok;
}

/** The deny and allow rules missing from the settings file, or undefined when it has them all. */
export function rulesChange(settingsFile: string): Change | undefined {
  const settings = readSettings(settingsFile);
  const deny = addRules(settings, "deny", denyRules(path.dirname(settingsFile)), settingsFile).map(
    (rule) => `deny ${rule}`,
  );
  const added = [...deny, ...addRules(settings, "allow", ALLOW_RULES, settingsFile).map((rule) => `allow ${rule}`)];
  if (added.length === 0) return undefined;
  return {
    says: [`add ${added.length} rule${added.length === 1 ? "" : "s"} to ${settingsFile}:`, ...added],
    apply: () => {
      // The person's own file: one copy of what was there before the first change.
      if (existsSync(settingsFile) && !existsSync(`${settingsFile}.honsha.bak`))
        copyFileSync(settingsFile, `${settingsFile}.honsha.bak`);
      writeJsonFile(settingsFile, settings);
    },
  };
}

/** The shim, when it is missing or differs from this kit's. */
export function shimChange(dir: string): Change | undefined {
  const file = shimFile(dir);
  if (existsSync(file) && readFileSync(file, "utf8") === SHIM) return undefined;
  return {
    says: [`write the timers' shim ${file}`, `the timers run: node "${file}" <command>`],
    apply: () => {
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, SHIM, { encoding: "utf8", mode: 0o755 });
    },
  };
}

/** The agent's login that host setup remembered in host.json, for `doctor` to check against. */
export function knownAgent(dir: string): string | undefined {
  const value = readJsonFileIfExists(path.join(dir, "host.json"));
  return isRecord(value) && typeof value["agent"] === "string" ? value["agent"] : undefined;
}

/** gh signed in as the agent alone, with git using gh's sign-in (§13). The person holds the token. */
async function signInSteps(options: SetupOptions, runner: Runner): Promise<{ changes: Change[]; todo: string[] }> {
  const known = knownAgent(options.hostDir);
  const agent = options.agent ?? known;
  if (agent === undefined) return { changes: [], todo: ["honsha host setup --agent <the agent's GitHub login>"] };
  const changes: Change[] = [];
  const file = path.join(options.hostDir, "host.json");
  if (agent !== known)
    changes.push({ says: [`remember the agent ${agent} in ${file}`], apply: () => writeJsonFile(file, { agent }) });
  const accounts = await ghAccounts(runner);
  const mine = accounts.find((account) => account.login === agent);
  const todo = accounts
    .filter((account) => account.login !== agent)
    .map(
      (other) =>
        `gh auth logout --hostname ${GITHUB} --user ${other.login}   ` +
        `(and remove that account's GitHub credential from the OS credential manager)`,
    );
  if (!mine?.ok) {
    todo.unshift(
      `gh auth login --hostname ${GITHUB} --git-protocol https   ` +
        `(paste the agent's classic token: repo, workflow, read:org)`,
    );
  } else if (!mine.active) {
    todo.unshift(`gh auth switch --hostname ${GITHUB} --user ${agent}`);
  } else if (!(await gitUsesGh(runner))) {
    changes.push({
      says: [`run gh auth setup-git: git uses ${agent}'s sign-in for ${GITHUB}`],
      apply: async () => {
        const result = await runner("gh", ["auth", "setup-git", "--hostname", GITHUB], { timeoutMs: 60_000 });
        if (result.code !== 0) throw new CliError(`gh auth setup-git failed: ${programMessage(result)}`);
      },
    });
  }
  if (mine?.ok && mine.active) changes.push(...(await identityChanges(options.hostDir, agent, runner)));
  return { changes, todo };
}

/**
 * git's global user.name and user.email set to the agent's (§13), so that no commit carries the person's name. The
 * values before the first change are kept in the host folder, once, as the settings file's are.
 */
async function identityChanges(dir: string, agent: string, runner: Runner): Promise<Change[]> {
  const { want, have, differs } = await gitIdentity(runner, agent);
  if (!differs) return [];
  const kept = path.join(dir, "git-identity.honsha.bak");
  const says = [
    `set git's global ${Object.entries(want)
      .map(([key, value]) => `${key} to ${value}`)
      .join(" and ")}`,
    `the previous values are kept in ${kept}`,
  ];
  const apply = async (): Promise<void> => {
    if (!existsSync(kept)) writeJsonFile(kept, have);
    for (const [key, value] of Object.entries(want)) {
      const result = await runner("git", ["config", "--global", key, value]);
      if (result.code !== 0) throw new CliError(`git config --global ${key} failed: ${programMessage(result)}`);
    }
  };
  return [{ says, apply }];
}
