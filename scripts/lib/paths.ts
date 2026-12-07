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
 * The plugin's own folder on this machine, which the platform gives a hook as its argument and in its environment, or
 * null where it gave neither. An argument that the platform did not fill in still opens with `${`.
 */
export function givenMachineFolder(argument: string | undefined): string | null {
  const given = [argument, process.env.CLAUDE_PLUGIN_DATA].find(
    (value) => value !== undefined && value !== "" && !value.startsWith("${"),
  );
  return given ?? null;
}

/** The nearest folder at or above `start` that holds a profile, or null: the plugin acts nowhere else. */
export function findProjectRoot(start: string): string | null {
  let folder = resolve(start);
  for (;;) {
    if (existsSync(join(folder, PROFILE_FILE))) return folder;
    const parent = dirname(folder);
    if (parent === folder) return null;
    folder = parent;
  }
}
