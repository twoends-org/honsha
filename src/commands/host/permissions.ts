// The kit's rules, which the plugin's SessionStart hook (`context`) writes into Claude Code's user settings at each
// session's start: a rule a merged PR changes reaches the host with the plugin update, and binds that very session
// (probed on Claude Code 2.1.335). A plugin cannot ship them itself: a plugin's settings may hold only `agent` and
// `subagentStatusLine` (2.1.335). A session does not take one out: no allow rule approves a write to Claude Code's
// settings files (docs: permission-modes, "Protected paths"), and the next session's start writes it again.
//
// The deny rules (design §15: seatbelts) stop a confused session, not a determined one: Claude Code matches the
// command text, so `bash -c '...'` or a script gets past them. The boundary is GitHub's ruleset and the agent's rights
// (§14).
//
// Syntax (code.claude.com/docs/en/permissions): `*` matches any text, anywhere; a trailing ` *` also matches the
// bare command when it is the rule's only `*`; deny rules apply to every part of a compound command and past
// leading variable assignments; a Read rule also covers cat, head, tail and redirections in Bash. A user-level deny
// beats an allow at any other level.
import { copyFileSync, existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { CliError } from "../../lib/errors.ts";
import { isRecord, isStringArray, readJsonFile, writeJsonFile } from "../../lib/json.ts";
import { nonEmpty, toPosix } from "../../lib/paths.ts";

// The commands denied to the Bash tool, the one shell tool sessions keep. The PowerShell tool is denied whole: a bare
// rule removes it from the session (docs: permissions, "Manage permissions", 2.1.335) whatever turns it on (Windows
// without Git Bash, its default for claude.ai accounts, CLAUDE_CODE_USE_POWERSHELL_TOOL, a scoped PowerShell rule), and
// a deny at any settings level wins over an allow at another. Rules on PowerShell's command text would keep it on,
// where a Read rule does not cover its file cmdlets. On Windows the kit's sessions need Git Bash, which Git ships.
const COMMANDS = [
  // Merging is the person's alone; `gh pr merge --auto` and the API's merge and auto-merge calls included.
  "gh pr merge *",
  "gh api *merge*",
  "gh api *Merge*",
  // Approving is the person's too; so is reviewing, whose comment and body no names scan reads: `gh pr review` whole,
  // and the API's review event and workflow-run approvals.
  "gh pr review*",
  "gh api *APPROVE*",
  "gh api *approve*",
  // Pushing, a force-push included: it is `honsha pr`'s step, which scans the change for personal names first and
  // never forces. The rules match the command a session writes, not the push that `pr` has Node run without a
  // shell (docs: permissions, "What a Bash rule doesn't match"): `git push` and, from another folder, `git -C <dir>
  // push`; other options before `push` (`-c`, `--git-dir`) get past them. `*` matches spaces too, so a `git -C`
  // command with the word `push` later, in a commit message say, is refused as well: run it from its folder.
  "git push *",
  "git -C * push",
  "git -C * push *",
  "* --no-verify*",
  // Posting by hand: `honsha post` opens an issue or comments, and `honsha pr` opens and edits a PR, each after
  // scanning a public repository's post for personal names. The API's posts to issues and PRs send fields or a body
  // (the explicit methods are denied below), before or after the endpoint; the GraphQL ones are mutations.
  ...["issue create", "issue comment", "issue edit", "pr comment", "pr create", "pr edit"].map((post) => `gh ${post}*`),
  // Closing or reopening with a comment (`-c`, `--comment`) posts it too.
  ...["issue close", "issue reopen", "pr close", "pr reopen"].flatMap((change) =>
    [" -c", " * -c", " *--comment"].map((flag) => `gh ${change}${flag}*`),
  ),
  ...["issues", "pulls"].flatMap((endpoint) =>
    ["-f", "-F", "--field", "--raw-field", "--input"].flatMap((field) => [
      `gh api *${endpoint}* ${field}*`,
      `gh api ${field}*${endpoint}*`,
      `gh api * ${field}*${endpoint}*`,
    ]),
  ),
  "gh api graphql*mutation*",
  // Settings: the API's explicit methods (its reads need none), and the commands that edit a repository's
  // settings, secrets and variables.
  "gh api *-X*",
  "gh api *--method*",
  "gh repo edit *",
  "gh secret *",
  "gh variable *",
  // The agent's token, which gh prints on request; so does gh's git helper, which `host setup` gives git, and so
  // through it do git's credential commands (`git credential fill`, the `credential-*` helpers, git's store too).
  // The git rules match as the push rules do, a `git -C` command with the word `credential` later included.
  "gh auth token*",
  "gh auth status *-t*",
  "gh auth git-credential*",
  "git credential*",
  "git -C * credential*",
  // Signing in as another account, the person's included, or switching to one gh already holds.
  "gh auth login*",
  "gh auth switch*",
];

/** The deny rules, for a Claude Code user folder (where the Telegram channel keeps its bot token). */
export function denyRules(claudeDir: string, home = os.homedir(), env = process.env): string[] {
  return [
    ...COMMANDS.map((command) => `Bash(${command})`),
    "PowerShell",
    // The desktop app's "Merge when ready" switch, which only auto mode's classifier and the app's approval held back.
    "mcp__ccd_pr__set_auto_merge",
    // The Telegram bot's token (§15) and the host's credential stores: a Read rule covers Claude Code's file
    // tools and Bash's file commands.
    ...[path.join(claudeDir, "channels", "telegram", ".env"), ...credentialStores(claudeDir, home, env)].map(
      (file) => `Read(${pathRule(file, home)})`,
    ),
  ];
}

/**
 * Where the host keeps credentials: Claude Code's sign-in (a file outside macOS), git's credential store in both
 * of its places, the SSH keys, and gh's hosts.yml where no keyring holds the token, in the folder gh picks.
 */
function credentialStores(claudeDir: string, home: string, env: NodeJS.ProcessEnv): string[] {
  const xdg = nonEmpty(env["XDG_CONFIG_HOME"]);
  const appData = process.platform === "win32" && xdg === undefined ? nonEmpty(env["APPDATA"]) : undefined;
  const config = xdg ?? path.join(home, ".config");
  const gh =
    nonEmpty(env["GH_CONFIG_DIR"]) ??
    (appData === undefined ? path.join(config, "gh") : path.join(appData, "GitHub CLI"));
  const inHome = [".git-credentials", ".ssh/**"].map((file) => path.join(home, file));
  return [
    path.join(claudeDir, ".credentials.json"),
    ...inHome,
    path.join(config, "git/credentials"),
    path.join(gh, "hosts.yml"),
  ];
}

// Auto-fix (§7), mostly refused by auto mode's classifier: a matching allow rule decides before it (docs:
// permission-modes). The rule names a server and a tool, so it assumes no MCP server other than the desktop app's
// is named `ccd_pr`. A hook's deny decides even over this rule: the plugin's `monitor` hook refuses a call that
// carries any parameter but the four that switch only Auto-fix and auto-archive, and every call while it fails
// (src/commands/monitor.ts). That the tool's schema still says so is checked by the skill `work` before each call:
// the app gives its schema to its own sessions alone, and no script sees it (`claude mcp list` has no `ccd_pr`).
export const ALLOW_RULES: readonly string[] = ["mcp__ccd_pr__set_monitor"];

/**
 * The kit's rules missing from the settings file, and how to add them; undefined when it has them all. It takes none
 * out: none has been dropped or narrowed yet, and the PR that first does so has it remove the old one; adding a rule
 * needs no removal.
 */
export function rulesChange(settingsFile: string): { added: string[]; apply(): void } | undefined {
  const settings = readSettings(settingsFile);
  const deny = addRules(settings, "deny", denyRules(path.dirname(settingsFile)), settingsFile).map(
    (rule) => `deny ${rule}`,
  );
  const added = [...deny, ...addRules(settings, "allow", ALLOW_RULES, settingsFile).map((rule) => `allow ${rule}`)];
  if (added.length === 0) return undefined;
  return {
    added,
    apply: () => {
      // The person's own file: one copy of what was there before the first change.
      if (existsSync(settingsFile) && !existsSync(`${settingsFile}.honsha.bak`))
        copyFileSync(settingsFile, `${settingsFile}.honsha.bak`);
      writeJsonFile(settingsFile, settings);
    },
  };
}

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
