// The pre-push guard of a project: a git hook that refuses a push to the default branch and a force push. Git does
// not clone hooks, so `honsha init` places it and every session's start places it again where it is missing or old.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { git } from "./git.ts";
import { PLUGIN_ROOT } from "./paths.ts";

export const PRE_PUSH_TEMPLATE = join(PLUGIN_ROOT, "templates", "pre-push");

/** The line by which the plugin knows a hook as its own. */
const MARKER = "# honsha:pre-push";

export type GuardState =
  /** Written where there was none. */
  | "placed"
  /** Rewritten, since the plugin's text changed. */
  | "updated"
  | "current"
  /** Another hook is there, which the plugin does not touch. */
  | "foreign"
  /** The repository keeps its hooks elsewhere (`core.hooksPath`), which the plugin does not touch. */
  | "hooks-path"
  | "not-a-repository";

export function ensurePrePush(root: string): GuardState {
  const hooks = git(root, "rev-parse", "--git-path", "hooks");
  if (hooks === null) return "not-a-repository";
  if (git(root, "config", "--get", "core.hooksPath")) return "hooks-path";

  const wanted = readFileSync(PRE_PUSH_TEMPLATE, "utf8");
  const folder = resolve(root, hooks);
  const file = join(folder, "pre-push");
  if (!existsSync(file)) {
    mkdirSync(folder, { recursive: true });
    writeFileSync(file, wanted, { mode: 0o755 });
    return "placed";
  }
  const found = readFileSync(file, "utf8");
  if (found === wanted) return "current";
  if (!found.split("\n").includes(MARKER)) return "foreign";
  writeFileSync(file, wanted, { mode: 0o755 });
  return "updated";
}
