// Which kit runs, and whether it is behind the kit's main (design §4): on a host `verify` refuses to run on a kit
// behind main, and `doctor` warns.
//
// The kit runs from a git clone (kit development) or from the plugin that Claude Code installed at user scope and
// records in <claude dir>/plugins/installed_plugins.json. A plugin without a version in its manifest gets its
// commit, shortened to 12 characters, as its version, so each merge to main is a version. The kit's repository is
// the plugin's marketplace source (known_marketplaces.json beside it), or the clone's origin remote; its main comes
// from `git ls-remote`. Both files are Claude Code's own and may change shape: `doctor` reads them every day.
import { existsSync, realpathSync } from "node:fs";
import path from "node:path";
import { programMessage, runSync, type Runner } from "./exec.ts";
import { hasFields, isRecord, readJsonFileIfExists } from "./json.ts";
import { quoted } from "./quoted.ts";

export interface InstalledPlugin {
  /** `honsha@<marketplace>`. */
  id: string;
  marketplace: string;
  version: string;
  installPath: string;
}

export type Kit = { kind: "clone"; root: string } | { kind: "plugin"; plugin: InstalledPlugin };

export type Comparison =
  | { status: "current" | "behind"; main: string; /** How to bring the kit up to date. */ update: string }
  | { status: "unknown"; summary: string; details: string[] };

const PLUGIN = "honsha@";
const COMMIT = /^[0-9a-f]{7,40}$/;

/** The honsha plugin installed at user scope, or undefined when there is none. */
export function installedPlugin(claudeDir: string): InstalledPlugin | undefined {
  const value = readJsonFileIfExists(path.join(claudeDir, "plugins", "installed_plugins.json"));
  const plugins = isRecord(value) && isRecord(value["plugins"]) ? value["plugins"] : {};
  for (const [id, installs] of Object.entries(plugins)) {
    if (!id.startsWith(PLUGIN) || !Array.isArray(installs)) continue;
    const install = installs.filter(isRecord).find((entry) => entry["scope"] === "user");
    if (hasFields(install, { version: "string", installPath: "string" }))
      return {
        id,
        marketplace: id.slice(PLUGIN.length),
        version: install.version,
        installPath: install.installPath,
      };
  }
  return undefined;
}

/** The kit that runs from `root`: the root of a git clone, or the installed plugin's folder; undefined when neither. */
export function runningKit(root: string, claudeDir: string): Kit | undefined {
  // An empty prefix: `root` is the clone's root, not a folder inside another repository.
  const prefix = runSync("git", ["rev-parse", "--show-prefix"], { cwd: root });
  if (prefix.code === 0 && prefix.stdout.trim() === "") return { kind: "clone", root };
  const plugin = installedPlugin(claudeDir);
  return plugin !== undefined && samePath(plugin.installPath, root) ? { kind: "plugin", plugin } : undefined;
}

/**
 * An older copy hands a command over (src/cli.ts) with this variable set, and runs the command itself unless the
 * installed copy writes to its file descriptor 3, which it does once the command is loaded. Every later version keeps
 * that signal: without it, an older copy would run each command a second time.
 */
export const HANDED_OVER = "HONSHA_HANDED_OVER";

/**
 * Whether an older copy handed this command over, and that copy's folder, which it sets as the variable's value
 * (copies before 2026-12-05 set "1"): the one the session loaded. The variable is taken out of the environment, so
 * that no program the command starts (the hooks of a reviewer's session) takes the hand-over for its own and writes
 * to its own fd 3.
 */
const handOver = process.env[HANDED_OVER];
export const handedOver = handOver !== undefined;
export const loadedCopy = handOver !== undefined && path.isAbsolute(handOver) ? handOver : undefined;
delete process.env[HANDED_OVER];

/**
 * The installed plugin's CLI when `root` is another version of it in Claude Code's cache: an older copy that a
 * session loaded before an update, and keeps until /reload-plugins (design §4). Undefined otherwise, and when that
 * CLI is missing: the older copy then runs itself, as before the hand-over, and its `verify` refuses.
 */
export function installedCli(root: string, claudeDir: string): string | undefined {
  const plugin = installedPlugin(claudeDir);
  if (
    plugin === undefined ||
    samePath(plugin.installPath, root) ||
    !samePath(path.dirname(path.resolve(plugin.installPath)), path.dirname(root))
  )
    return undefined;
  const cli = path.join(plugin.installPath, "src", "cli.ts");
  return existsSync(cli) ? cli : undefined;
}

export async function compareWithMain(kit: Kit, claudeDir: string, run: Runner): Promise<Comparison> {
  if (kit.kind === "plugin" && !COMMIT.test(kit.plugin.version))
    return unknown(
      `${kit.plugin.id} has the version "${kit.plugin.version}", not a commit: it cannot be compared with main`,
    );
  const url = kit.kind === "clone" ? originUrl(kit.root) : marketplaceUrl(claudeDir, kit.plugin.marketplace);
  if (url === undefined || url.startsWith("-")) {
    return unknown("the kit's repository is unknown", [
      kit.kind === "clone"
        ? `${kit.root} has no origin remote`
        : `the marketplace of ${kit.plugin.id} names no git repository`,
    ]);
  }
  const remote = await run("git", ["ls-remote", url, "refs/heads/main"], {
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
    timeoutMs: 60_000,
  });
  const main = /^([0-9a-f]{40})\s/.exec(remote.stdout)?.[1];
  if (remote.code !== 0 || main === undefined) {
    const said = quoted(withoutCredentials(programMessage(remote)).split("\n").at(-1) ?? "");
    return unknown(`cannot read the main of ${withoutCredentials(url)}`, said === "" ? [] : [said]);
  }
  // The next `honsha` runs the updated plugin, also in a session that loaded an older copy (installedCli).
  if (kit.kind === "plugin")
    return {
      status: main.startsWith(kit.plugin.version) ? "current" : "behind",
      main,
      update: `run \`claude plugin update ${kit.plugin.id}\``,
    };
  // A clone may be ahead of main (a kit work item), never missing it.
  const known = runSync("git", ["cat-file", "-e", `${main}^{commit}`], { cwd: kit.root }).code === 0;
  const contains = known && runSync("git", ["merge-base", "--is-ancestor", main, "HEAD"], { cwd: kit.root }).code === 0;
  const update = `bring the kit's main into ${kit.root}: \`git pull\` on main, or rebase this branch on origin/main`;
  return { status: contains ? "current" : "behind", main, update };
}

function originUrl(root: string): string | undefined {
  const origin = runSync("git", ["remote", "get-url", "origin"], { cwd: root });
  return origin.code === 0 && origin.stdout.trim() !== "" ? origin.stdout.trim() : undefined;
}

/**
 * The kit's repository on GitHub, `owner/name`, from the plugin's marketplace: GitHub's `repo`, a GitHub URL, or a
 * local clone whose origin is one; undefined otherwise. It becomes part of an API path: GitHub's own characters only,
 * and no `.` or `..` segment. A URL that carries credentials is not read.
 */
export function kitRepo(claudeDir: string, plugin: InstalledPlugin): string | undefined {
  const source = marketplaceUrl(claudeDir, plugin.marketplace) ?? "";
  // Only a clone's root has its own `.git`: a folder inside another clone would answer with that clone's origin.
  const url = existsSync(path.join(source, ".git")) ? (originUrl(source) ?? "") : source;
  return /^(?:https:\/\/github\.com\/|git@github\.com:)([A-Za-z0-9-]+\/\w[\w.-]*?)(?:\.git)?\/?$/.exec(url)?.[1];
}

/** The git repository a marketplace comes from: GitHub's `repo`, or a git `url` or local `path`. */
function marketplaceUrl(claudeDir: string, name: string): string | undefined {
  const value = readJsonFileIfExists(path.join(claudeDir, "plugins", "known_marketplaces.json"));
  const entry = isRecord(value) ? value[name] : undefined;
  const source = isRecord(entry) && isRecord(entry["source"]) ? entry["source"] : {};
  if (typeof source["repo"] === "string") return `https://github.com/${source["repo"]}.git`;
  const other = source["url"] ?? source["path"];
  return typeof other === "string" ? other : undefined;
}

/** Real paths on both sides: Windows may spell one with short 8.3 names. */
function samePath(a: string, b: string): boolean {
  try {
    return realpathSync.native(a) === realpathSync.native(b);
  } catch {
    return false;
  }
}

/** A remote URL can carry a token (`https://user:token@host/...`): it never reaches the output. */
function withoutCredentials(text: string): string {
  return text.replace(/\/\/[^/@\s]+@/g, "//");
}

function unknown(summary: string, details: string[] = []): Comparison {
  return { status: "unknown", summary, details };
}
