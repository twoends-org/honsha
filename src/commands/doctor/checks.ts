// doctor's checks of the host (design §4, §13, §14). Each returns one line of the checklist.
import { writeFileSync } from "node:fs";
import path from "node:path";
import { programMessage, type RunResult, type Runner } from "../../lib/exec.ts";
import { isRecord, readJsonFileIfExists } from "../../lib/json.ts";
import { compareWithMain, type InstalledPlugin } from "../../lib/kit.ts";
import { ciListBehind } from "../../lib/names.ts";
import { withTempDir } from "../../lib/paths.ts";
import { quoted, QUOTED } from "../../lib/quoted.ts";
import { shimChange } from "../host.ts";
import { rulesChange } from "../host/permissions.ts";
import { shimFile } from "../host/shim.ts";
import { ghAccounts, gitIdentity, gitUsesGh } from "../host/signin.ts";
import { lintArgs } from "../verify/lint.ts";
import { loadRuleset } from "../verify/ruleset.ts";
import { BETTERLEAKS } from "../verify/secrets.ts";
import type { Io } from "../verify/step.ts";
import { check, type Check } from "./checklist.ts";

/** What doctor runs and reads: `dlx` is `pnpm dlx` held to the kit's release age (lib/pnpm.ts). */
export type DoctorIo = Pick<Io, "run" | "pnpm" | "dlx" | "now" | "out">;

export const DAY = 86_400_000;
const TOKEN_WARN_DAYS = 14;
// §14's scopes as GitHub lists them: `security_events` is one of `repo`'s, and GitHub drops it from a token's list.
const TOKEN_SCOPES = ["read:org", "repo", "workflow"];
// Only the type-aware half of the lint (tsgolint) reports a floating promise.
const FLOATING = "async function later(): Promise<void> {}\nlater();\n";
const FINDING = "typescript(no-floating-promises)";
// The lines of Node's error that name a native binary the system refused, as Windows' application control (Smart App
// Control) refuses an unsigned one. A program it refused to start: tsgolint's launcher starts tsgolint.exe with a
// synchronous spawn, whose error names it, libuv having no name for that refusal: `<ref *1> Error: spawnSync
// C:\…\tsgolint.exe UNKNOWN`. A binding it refused to load: Node's ERR_DLOPEN_FAILED, whose message is the system's
// reason, in the system's language, then the binding's path, `\\?\C:\…\oxlint.win32-x64-msvc.node`. oxlint's loader
// keeps only that message, as a cause of its `Cannot find native binding`, which Node prints nested: `cause: Error: …`.
const REFUSED = /^ *(?:<ref \*\d+> |cause: )?Error: (?:spawnSync (.+) UNKNOWN\r?$|(.*)\r*\n *\\\\\?\\(.+\.node)\r?$)/m;

export function checkNode(version: string): Check {
  const [major = 0, minor = 0] = version.replace(/^v/, "").split(".").map(Number);
  const ok = major > 26 || (major === 26 && minor >= 13);
  return check(ok ? "ok" : "fail", "node", ok ? version : `${version}: the kit needs Node 26.13 or later`);
}

/**
 * The oldest Claude Code the kit runs on. From 2.1.295 a hook's `"onFailure": "block"` (hooks.json) refuses the call
 * when the hook fails (design §7 step 6); an older version lets the call through, so a failing `rules` or `monitor`
 * hook would not deny.
 */
export const CLAUDE_MINIMUM = [2, 1, 295];

export async function checkTool(name: string, running: Promise<RunResult>): Promise<Check> {
  const result = await running;
  if (result.code !== 0) return check("fail", name, `${name} --version failed: ${quoted(programMessage(result))}`);
  const said = result.stdout.trim();
  // Claude Code alone has a minimum, the kit's.
  return name === "claude" ? checkClaude(said) : check("ok", name, quoted(said));
}

/** `claude --version`'s answer, held to CLAUDE_MINIMUM. */
export function checkClaude(said: string): Check {
  const minimum = `the kit needs Claude Code ${CLAUDE_MINIMUM.join(".")} or later`;
  const version = /^(\d{1,9})\.(\d{1,9})\.(\d{1,9})(?![\d.])/.exec(said)?.slice(1).map(Number);
  if (version === undefined) return check("fail", "claude", `no version in its answer "${quoted(said)}": ${minimum}`);
  const first = version.map((part, i) => part - (CLAUDE_MINIMUM[i] ?? 0)).find((difference) => difference !== 0);
  if ((first ?? 0) >= 0) return check("ok", "claude", quoted(said));
  return check("fail", "claude", `${version.join(".")}: ${minimum}, whose failing hooks refuse the call`, [
    "claude update",
  ]);
}

/** verify downloads Betterleaks itself, pinned per platform: a host without a pin cannot scan for secrets. */
export function checkBetterleaks(platform: string, arch: string): Check {
  if (BETTERLEAKS.assets[`${platform}-${arch}`])
    return check("ok", "betterleaks", `${BETTERLEAKS.version} pinned for ${platform}-${arch}; verify downloads it`);
  return check(
    "fail",
    "betterleaks",
    `${BETTERLEAKS.version} is not pinned for ${platform}-${arch}: verify cannot scan for secrets here`,
  );
}

/**
 * The kit's pinned lint runs here as verify runs it: a host's application control can refuse a native binary, such as
 * oxlint's binding or tsgolint.exe. A one-file project with a floating promise must get that finding.
 */
export async function checkLint(io: DoctorIo, kitRoot: string): Promise<Check> {
  const lint = loadRuleset(kitRoot, "typescript")?.lint;
  if (!lint) return check("fail", "lint", `no TypeScript lint rule set in ${kitRoot}`);
  return withTempDir("honsha-doctor-", async (dir) => {
    const file = path.join(dir, "floating.ts");
    writeFileSync(file, FLOATING, "utf8");
    const result = await io.dlx(lintArgs(lint, [file]), { cwd: dir, timeoutMs: 600_000 });
    if (result.stdout.includes(FINDING)) return check("ok", "lint", `${lint.packages.join(" and ")} run here`);
    // Node prints those errors in a few KB; only the start of the standard error is searched.
    const [, program, reason, binding] = REFUSED.exec(result.stderr.slice(0, 65_536)) ?? [];
    const refused = program ?? binding;
    // A path too long to quote whole keeps its end, which names the binary: a pnpm dlx path can be that long.
    const shown = refused !== undefined && refused.length > QUOTED ? `…${refused.slice(1 - QUOTED)}` : refused;
    // A binding's line quotes the system's reason instead of naming application control: other reasons fail a load too.
    if (shown !== undefined)
      return check(
        "fail",
        "lint",
        `the system refused to ${program === undefined ? "load" : "start"} ${quoted(path.win32.basename(shown))}` +
          (reason === undefined ? ", as application control such as Smart App Control does" : `: ${quoted(reason)}`),
        [quoted(shown), "Windows hosts run with Smart App Control off: README, Install"],
      );
    return check(
      "fail",
      "lint",
      `the pinned lint did not report ${FINDING} (${result.timedOut ? "timed out" : `exit ${result.code}`})`,
      programMessage(result).split("\n").slice(-10).map(quoted),
    );
  });
}

/**
 * gh and git signed in as the agent only (§13), its token in the OS keyring (§14), git's global identity the agent's.
 * Another identity is not printed: it is most likely the person's. When gh cannot confirm the agent's account id, or
 * git's global identity cannot be read, the line fails and its summary says so; the error, quoted, joins its other
 * problems instead of hiding them.
 */
export async function checkSignIn(run: Runner, agent: string | undefined): Promise<Check> {
  const accounts = await ghAccounts(run);
  const active = accounts.find((account) => account.active);
  if (!active)
    return check("fail", "sign-in", "gh is not signed in to github.com", ["honsha host setup says what to run"]);
  if (!active.ok) return check("fail", "sign-in", `gh's token for ${active.login} does not work`, ["gh auth status"]);
  if (agent === undefined)
    return check("warn", "sign-in", `gh is signed in as ${active.login}; the agent is not known yet`, [
      "honsha host setup --agent <login>",
    ]);
  if (active.login !== agent)
    return check("fail", "sign-in", `gh is signed in as ${active.login}, not the agent ${agent}`, [
      "honsha host setup",
    ]);
  const problems = accounts
    .filter((account) => account.login !== agent)
    .map((account) => `gh also holds ${account.login}: sign it out (§13)`);
  if (active.tokenSource !== "keyring")
    problems.push(`the agent's token comes from ${active.tokenSource}, not the OS keyring`);
  if (!(await gitUsesGh(run))) problems.push("git does not use gh's sign-in: honsha host setup");
  const identity = await gitIdentity(run, agent).catch(quoted);
  if (typeof identity === "string")
    return check("fail", "sign-in", `gh is signed in as ${agent}, but the agent's identity cannot be confirmed`, [
      ...problems,
      identity,
    ]);
  if (identity.differs) problems.push("git's global user.name and user.email are not the agent's: honsha host setup");
  if (problems.length === 0) return check("ok", "sign-in", `gh and git signed in as ${agent}`);
  return check("warn", "sign-in", `gh is signed in as ${agent}`, problems);
}

/**
 * A classic token's scopes and expiry are in response headers (§14: exactly its scopes; warn 14 days ahead of the
 * expiry). A missing scope fails, an extra one warns (least privilege). The response body is not read.
 */
export async function checkToken(run: Runner, now: Date): Promise<Check> {
  const result = await run("gh", ["api", "--include", "user"], { timeoutMs: 60_000 });
  const headers = result.stdout.split(/\r?\n\r?\n/)[0] ?? "";
  if (result.code !== 0) return check("fail", "token", "gh api user failed: the token does not work");
  const scopes = (/^x-oauth-scopes:(.*)$/im.exec(headers)?.[1] ?? "")
    .split(",")
    .map((scope) => scope.trim())
    .filter((scope) => scope !== "");
  // A scope is printed: anything but a scope's name is refused, so that no control character reaches the terminal.
  if (scopes.some((scope) => !/^[a-z0-9_:]+$/.test(scope)))
    return check("fail", "token", "cannot read the scopes GitHub reports");
  const missing = TOKEN_SCOPES.filter((scope) => !scopes.includes(scope));
  const extra = scopes.filter((scope) => !TOKEN_SCOPES.includes(scope));
  const expiry = checkExpiry(headers, now);
  const status = missing.length > 0 ? "fail" : extra.length > 0 && expiry.status === "ok" ? "warn" : expiry.status;
  const problems = [
    ...missing.map((scope) => `missing the scope ${scope} (§14)`),
    ...extra.map((scope) => `the scope ${scope} is not one of §14's`),
  ];
  return check(
    status,
    "token",
    `${expiry.summary}; scopes ${scopes.length > 0 ? scopes.join(", ") : "none"}`,
    problems,
  );
}

function checkExpiry(headers: string, now: Date): Check {
  const header = /^github-authentication-token-expiration:[ \t]*(.+)$/im.exec(headers)?.[1];
  if (header === undefined)
    return check(
      "warn",
      "token",
      "GitHub reports no expiry: the agent's token is a classic token that expires within a year",
    );
  const expires = parseExpiry(header);
  // The header's value is not printed: it may carry control characters and has no length cap.
  if (Number.isNaN(expires.getTime())) return check("warn", "token", "cannot read the expiry GitHub reports");
  const days = Math.floor((expires.getTime() - now.getTime()) / DAY);
  const date = expires.toISOString().slice(0, 10);
  if (days < 0) return check("fail", "token", `expired on ${date}`);
  if (days <= TOKEN_WARN_DAYS)
    return check("warn", "token", `expires on ${date}, in ${days} days: make a new one and sign gh in again`);
  return check("ok", "token", `expires on ${date}, in ${days} days`);
}

/** `2027-02-23 23:00:00 UTC` or `2027-02-23 23:00:00 -0700`. */
export function parseExpiry(text: string): Date {
  const match = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}) (UTC|[+-]\d{4})$/.exec(text.trim());
  if (!match) return new Date(Number.NaN);
  const [, date = "", time = "", offset = ""] = match;
  const zone = offset === "UTC" ? "Z" : `${offset.slice(0, 3)}:${offset.slice(3)}`;
  return new Date(`${date}T${time}${zone}`);
}

/** The installed plugin (lib/kit.ts) against the kit's main; Claude Code's user settings say whether it is disabled. */
export async function checkPlugin(run: Runner, claudeDir: string, plugin: InstalledPlugin | undefined): Promise<Check> {
  if (!plugin)
    return check("fail", "plugin", "honsha is not installed at user scope", [
      "claude plugin marketplace add <org>/honsha",
      "claude plugin install honsha@honsha --scope user",
    ]);
  const settings = readJsonFileIfExists(path.join(claudeDir, "settings.json"));
  if (isRecord(settings) && isRecord(settings["enabledPlugins"]) && settings["enabledPlugins"][plugin.id] === false)
    return check("fail", "plugin", `${plugin.id} is disabled`, [`claude plugin enable ${plugin.id}`]);
  const comparison = await compareWithMain({ kind: "plugin", plugin }, claudeDir, run);
  if (comparison.status === "unknown") return check("warn", "plugin", comparison.summary, comparison.details);
  if (comparison.status === "current")
    return check("ok", "plugin", `${plugin.id} at ${plugin.version}, the kit's main`);
  return check(
    "warn",
    "plugin",
    `${plugin.id} at ${plugin.version} is behind the kit's main ${comparison.main.slice(0, 12)}`,
    [comparison.update],
  );
}

/**
 * HONSHA_NAMES, the list of the kit's `names` workflow, against this host's list (lib/names.ts, ciListBehind): only
 * the secret's time is read, never its value, and no name is printed.
 */
export async function checkNames(run: Runner, hostDir: string, repo: string | undefined): Promise<Check> {
  if (repo === undefined)
    return check(
      "fail",
      "names",
      "the kit's repository is unknown: its marketplace is neither on GitHub nor a clone whose origin is",
    );
  const behind = await ciListBehind((args) => run("gh", args, { timeoutMs: 60_000 }), hostDir, repo);
  if (behind === undefined) return check("ok", "names", `HONSHA_NAMES in ${repo} holds this host's list`);
  return check("warn", "names", `HONSHA_NAMES in ${repo} may lack this host's list: ${behind}`, [
    "print it and store it again: README, The names check",
  ]);
}

/** The kit's rules are in Claude Code's user settings, where each session's start writes them. */
export function checkRules(settingsFile: string): Check {
  const missing = rulesChange(settingsFile)?.added;
  if (missing === undefined) return check("ok", "rules", `the kit's rules are in ${settingsFile}`);
  return check(
    "warn",
    "rules",
    `${missing.length} missing from ${settingsFile}: a session's start writes them, or says why it cannot`,
    missing,
  );
}

/** host setup's steps are done, and the shim reaches the installed plugin's CLI. */
export async function checkHostSetup(run: Runner, hostDir: string, pluginInstalled: boolean): Promise<Check> {
  const pending = shimChange(hostDir)?.says[0];
  if (pending !== undefined) return check("warn", "host setup", "not up to date: run honsha host setup", [pending]);
  if (!pluginInstalled) return check("ok", "host setup", "shim in place");
  const shim = await run(process.execPath, [shimFile(hostDir), "help"], { timeoutMs: 60_000 });
  if (shim.code !== 0)
    return check("fail", "host setup", "the timers' shim cannot run the plugin's CLI", [quoted(programMessage(shim))]);
  return check("ok", "host setup", "the timers' shim runs the plugin's CLI");
}

export const TRAINING_NOTE: Check = check(
  "note",
  "training",
  "the Claude Code CLI does not expose the model-training choice: " +
    "check that it is off at https://claude.ai/settings/data-privacy-controls",
);
