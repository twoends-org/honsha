// Where the plugin is, and where a project that has joined it is.

import { existsSync, lstatSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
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

/** Where `findProjectRoot` looked from `folder` and found no profile, for a message that begins with it. */
export function noProfileAt(folder: string): string {
  return `no ${PROFILE_FILE} at or above ${folder}, up to the top of the repository or worktree that holds it`;
}
