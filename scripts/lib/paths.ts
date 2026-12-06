// Where the plugin is, and where a project that has joined it is.

import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const PLUGIN_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const PROFILE_FILE = "honsha.json";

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
