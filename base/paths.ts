// Where the plugin is, and where a project that has joined it is.

import { existsSync, lstatSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve, win32 } from "node:path";
import { fileURLToPath } from "node:url";

export const PLUGIN_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const PROFILE_FILE = "honsha.json";

/** The name that Claude Code gives the folder of the copy of a plugin that it installs: the commit's first hex digits. */
const COMMIT_NAME = /^[0-9a-f]{7,40}$/;

/** The copy of the plugin that Claude Code installed: its commit, and the name that `claude plugin update` takes. */
export interface Installed {
  commit: string;
  /** `<plugin>@<marketplace>`. */
  name: string;
}

/**
 * Which copy of the plugin a folder is, by the place that Claude Code gives the one that it installs,
 * `<marketplace>/<plugin>/<commit>`, or null where the folder is named by no commit, as a clone's is.
 */
export function installed(plugin = PLUGIN_ROOT): Installed | null {
  const commit = basename(plugin);
  if (!COMMIT_NAME.test(commit)) return null;
  const named = dirname(plugin);
  return { commit, name: `${basename(named)}@${basename(dirname(named))}` };
}

/**
 * The plugin's folder in the person's home: what the plugin keeps for this machine and for no project. A command
 * finds it with no help from the platform, and so in a repository that has not joined too.
 */
export function homeFolder(): string {
  return join(homedir(), ".honsha");
}

/**
 * Whether a folder holds a profile: a file of that name, and no symbolic link to one. A link that a repository holds
 * may lead out of it, to what another project left on the machine or, on Windows, to a share of another host, which
 * is sent the person's credentials when it is opened: the plugin reads a profile through none, and a folder whose
 * profile is a link has not joined, as one that holds none. A name that cannot be asked is no profile either.
 */
export function holdsProfile(folder: string): boolean {
  try {
    return lstatSync(join(folder, PROFILE_FILE), { throwIfNoEntry: false })?.isFile() === true;
  } catch {
    return false;
  }
}

/**
 * Whether to look for a path is to ask another host for it: on Windows one that opens with two slashes names a share,
 * and the host that it names is sent the person's credentials. A session may be given such a path by what it reads, so a
 * hook asks this before it asks the file system. A share that holds the session's own folder was opened already, and a
 * drive of this machine in the long form, as `\\?\C:\`, is no share.
 */
export function onAnotherHost(path: string, folder: string, platform = process.platform): boolean {
  if (platform !== "win32") return false;
  // The long form of a share, `\\?\UNC\host\share`, is the same share.
  const rootOf = (each: string): string => {
    const whole = win32.resolve(folder, each).replace(/^\\\\[?.]\\UNC\\(?=[^\\]+\\[^\\])/i, "\\\\");
    return win32.parse(whole).root.toLowerCase();
  };
  const root = rootOf(path);
  return root.startsWith("\\\\") && !/^\\\\[?.]\\[a-z]:\\$/.test(root) && root !== rootOf(folder);
}

/**
 * The nearest folder at or above `start` that holds a profile, up to the top of the repository or worktree that holds
 * `start`, or null: what the plugin still does where there is none, `docs/project/architecture.md` says under "Trust".
 * The top is the first folder that holds a `.git`, a folder or a file, as git's own search finds it; a profile beyond
 * it is another repository's, as the main folder's is for a worktree of another branch that lies inside it, or a
 * project's for a repository nested in its folder. Only the file system is asked whether the two are there: no process
 * starts, no path is compared, and `start` need not exist yet.
 */
export function findProjectRoot(start: string): string | null {
  let folder = resolve(start);
  for (;;) {
    if (holdsProfile(folder)) return folder;
    if (existsSync(join(folder, ".git"))) return null;
    const parent = dirname(folder);
    if (parent === folder) return null;
    folder = parent;
  }
}

/** The repository that holds this folder inside it, where a `.git` lies above it and none beside it, or null. */
export function holderOf(folder: string): string | null {
  let top = folder;
  while (!existsSync(join(top, ".git"))) {
    const parent = dirname(top);
    if (parent === top) return null;
    top = parent;
  }
  return top === folder ? null : top;
}

/**
 * The folder of the profile that a guard judges by from `start`: the one at the top of the repository where that holds
 * one, whichever lies below it, and else the one that `findProjectRoot` finds. The commands refuse a profile below the
 * top, and whoever may push a branch may add one: it moves no guard.
 */
export function judgedRoot(start: string): string | null {
  const root = findProjectRoot(start);
  const top = root === null ? null : holderOf(root);
  return top !== null && holdsProfile(top) ? top : root;
}

/** Where `findProjectRoot` looked from `folder` and found no profile, for a message that begins with it. */
export function noProfileAt(folder: string): string {
  return `no ${PROFILE_FILE} at or above ${folder}, up to the top of the repository or worktree that holds it`;
}
