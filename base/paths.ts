// Where the plugin is, and where a project that has joined it is.

import { existsSync, lstatSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve, win32 } from "node:path";
import { fileURLToPath } from "node:url";

export const PLUGIN_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const PROFILE_FILE = "honsha.json";

const COMMIT_NAME = /^[0-9a-f]{7,40}$/;

export interface Installed {
  commit: string;
  /** As `claude plugin update` takes it: `<plugin>@<marketplace>`. */
  name: string;
}

/**
 * Reads the place where Claude Code installs a copy, `<marketplace>/<plugin>/<commit>`: null for any other folder, such
 * as a clone.
 */
export function installed(plugin = PLUGIN_ROOT): Installed | null {
  const commit = basename(plugin);
  if (!COMMIT_NAME.test(commit)) return null;
  const named = dirname(plugin);
  return { commit, name: `${basename(named)}@${basename(dirname(named))}` };
}

/**
 * Holds what the plugin keeps for this machine and for no project. A command finds it without the platform's help, and
 * so also in a repository that has not joined.
 */
export function homeFolder(): string {
  return join(homedir(), ".honsha");
}

/**
 * A symbolic link is no profile: one that a repository holds may lead to what another project left on the machine or,
 * on Windows, to a share of another host, which is sent the person's credentials when it is opened.
 */
export function holdsProfile(folder: string): boolean {
  try {
    return lstatSync(join(folder, PROFILE_FILE), { throwIfNoEntry: false })?.isFile() === true;
  } catch {
    return false;
  }
}

/**
 * On Windows a path that opens with two slashes names a share, and to look for it sends its host the person's
 * credentials: a hook asks this first, since what a session reads may give it such a path. A share that holds the
 * session's own folder was opened already, and `\\?\C:\` is a drive of this machine.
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
 * Stops at the first folder that holds a `.git`, a folder or a file: a profile above it is another repository's, as for
 * a worktree or a repository nested in a project's folder. It asks the file system and starts no git, and `start` need
 * not exist yet.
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

/** Null where the folder is the top of a repository itself, or is in none. */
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
 * A profile at the top of the repository wins over one below it: whoever may push a branch could add one there to move
 * a guard, and the commands refuse it.
 */
export function judgedRoot(start: string): string | null {
  const root = findProjectRoot(start);
  const top = root === null ? null : holderOf(root);
  return top !== null && holdsProfile(top) ? top : root;
}

export function noProfileAt(folder: string): string {
  return `no ${PROFILE_FILE} at or above ${folder}, up to the top of the repository or worktree that holds it`;
}
