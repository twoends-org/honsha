// The rules `host setup` writes into Claude Code's user settings. The deny rules (design §15: seatbelts) stop a
// confused session, not a determined one: Claude Code matches the command text, so `bash -c '...'` or a script gets
// past them. The boundary is GitHub's ruleset and the agent's rights (§14).
//
// Syntax (code.claude.com/docs/en/permissions): `*` matches any text, anywhere; a trailing ` *` also matches the
// bare command when it is the rule's only `*`; deny rules apply to every part of a compound command and past
// leading variable assignments; a Read rule also covers cat, head, tail and redirections in Bash. A user-level deny
// beats an allow at any other level.
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { CliError } from "../../lib/errors.ts";
import { isRecord, isStringArray, readJsonFile } from "../../lib/json.ts";
import { toPosix } from "../../lib/paths.ts";

/** The deny rules, for a Claude Code user folder (where the Telegram channel keeps its bot token). */
export function denyRules(claudeDir: string, home: string = os.homedir()): string[] {
  return [
    // Merging is the person's alone; `gh pr merge --auto` and the API's merge and auto-merge calls included, and the
    // desktop app's "Merge when ready" switch, which only auto mode's classifier and the app's approval held back.
    "Bash(gh pr merge *)",
    "Bash(gh api *merge*)",
    "Bash(gh api *Merge*)",
    "mcp__ccd_pr__set_auto_merge",
    // Pushing, a force-push included: it is `honsha pr`'s step, which scans the change for personal names first and
    // never forces. The rules match the command a session writes, not the push that `pr` has Node run without a
    // shell (docs: permissions, "What a Bash rule doesn't match"): `git push` and, from another folder, `git -C <dir>
    // push`; other options before `push` (`-c`, `--git-dir`) get past them. On Windows with Git Bash, Bash deny rules
    // turn the PowerShell tool off (docs: tools reference); a PowerShell rule would turn it on again, bound by that
    // rule alone.
    "Bash(git push *)",
    "Bash(git -C * push)",
    "Bash(git -C * push *)",
    "Bash(* --no-verify*)",
    // Settings: the API's explicit methods (its reads need none), and the commands that edit a repository's
    // settings, secrets and variables.
    "Bash(gh api *-X*)",
    "Bash(gh api *--method*)",
    "Bash(gh repo edit *)",
    "Bash(gh secret *)",
    "Bash(gh variable *)",
    // The tokens: the agent's, which gh prints on request, and the Telegram bot's (§15).
    "Bash(gh auth token*)",
    "Bash(gh auth status *-t*)",
    `Read(${pathRule(path.join(claudeDir, "channels", "telegram", ".env"), home)})`,
  ];
}

// Auto-fix (§7), mostly refused by auto mode's classifier: a matching allow rule decides before it (docs:
// permission-modes). The rule names a server and a tool, so it assumes no MCP server other than the desktop app's
// is named `ccd_pr`. A hook's deny decides even over this rule: the plugin's `monitor` hook refuses a call that
// carries any parameter but the four that switch only Auto-fix and auto-archive, and every call while it fails
// (src/commands/monitor.ts). That the tool's schema still says so is checked by the skill `work` before each call:
// the app gives its schema to its own sessions alone, and no script sees it (`claude mcp list` has no `ccd_pr`).
export const ALLOW_RULES: readonly string[] = ["mcp__ccd_pr__set_monitor"];

/** The settings file as an object; an empty one when it does not exist yet. Never guesses at a broken file. */
export function readSettings(file: string): Record<string, unknown> {
  if (!existsSync(file)) return {};
  const value = readJsonFile(file);
  if (!isRecord(value)) throw new CliError(`${file}: must be a JSON object`);
  return value;
}

/** Appends the rules missing from `permissions.<kind>`, keeping everything else; returns the ones added. */
export function addRules(
  settings: Record<string, unknown>,
  kind: "allow" | "deny",
  rules: readonly string[],
  file: string,
): string[] {
  const permissions = settings["permissions"] ?? {};
  if (!isRecord(permissions)) throw new CliError(`${file}: "permissions" must be an object`);
  const have = permissions[kind] ?? [];
  if (!isStringArray(have)) throw new CliError(`${file}: "permissions.${kind}" must be a list of rules`);
  const added = rules.filter((rule) => !have.includes(rule));
  if (added.length > 0) settings["permissions"] = { ...permissions, [kind]: [...have, ...added] };
  return added;
}

/** A Read rule's path: `~/` under the home folder, else `//` and the absolute path in POSIX form (`C:\x` is `/c/x`). */
function pathRule(file: string, home: string): string {
  const relative = path.relative(home, file);
  if (relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative)) return `~/${toPosix(relative)}`;
  return `/${toPosix(path.resolve(file)).replace(
    /^([A-Za-z]):/,
    (_match, drive: string) => `/${drive.toLowerCase()}`,
  )}`;
}
