// Where the plugin is, and where a project that has joined it is.

import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const PLUGIN_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const PROFILE_FILE = "honsha.json";

/**
 * The plugin's folder in the person's home: what the plugin keeps for this machine and for no project. A command
 * finds it with no help from the platform, and so in a repository that has not joined too.
 */
export function homeFolder(): string {
  return join(homedir(), ".honsha");
}

/**
 * The nearest folder at or above `start` that holds a profile, up to the top of the repository or worktree that holds
 * `start`, or null: the plugin acts nowhere else. The top is the first folder that holds a `.git`, a folder or a file,
 * as git's own search finds it; a profile beyond it is another repository's, as the main folder's is for a worktree of
 * another branch that lies inside it, or a project's for a repository nested in its folder. Only the file system is
 * asked whether the two are there: no process starts, no path is compared, and `start` need not exist yet.
 */
export function findProjectRoot(start: string): string | null {
  let folder = resolve(start);
  for (;;) {
    if (existsSync(join(folder, PROFILE_FILE))) return folder;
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
