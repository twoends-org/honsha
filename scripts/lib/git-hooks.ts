// The git hooks of a project. The pre-push guard refuses a push to the default branch and a force push; the commit
// check refuses a commit whose first line is not in the form of Conventional Commits; the secret check refuses a
// commit in which gitleaks finds a secret. Git does not clone hooks, so `honsha init` places them and every session's
// start places them again where they are missing or old.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { git } from "./git.ts";
import { PLUGIN_ROOT } from "./paths.ts";

/** A hook's name is git's name of its file, and what follows `honsha:` in the line by which the plugin knows it as its own. */
export type HookName = "pre-push" | "commit-msg" | "pre-commit";

/** The hooks in the order in which they are placed and said, with what each is called. */
export const HOOKS: readonly { name: HookName; title: string }[] = [
  { name: "pre-push", title: "the pre-push guard" },
  { name: "commit-msg", title: "the commit check" },
  { name: "pre-commit", title: "the secret check" },
];

export function hookTemplate(name: HookName): string {
  return join(PLUGIN_ROOT, "templates", name);
}

export type HookState =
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

export function ensureHook(root: string, name: HookName): HookState {
  const hooks = git(root, "rev-parse", "--git-path", "hooks");
  if (hooks === null) return "not-a-repository";
  if (git(root, "config", "--get", "core.hooksPath")) return "hooks-path";

  const wanted = readFileSync(hookTemplate(name), "utf8");
  const folder = resolve(root, hooks);
  const file = join(folder, name);
  if (!existsSync(file)) {
    mkdirSync(folder, { recursive: true });
    writeFileSync(file, wanted, { mode: 0o755 });
    return "placed";
  }
  const found = readFileSync(file, "utf8");
  if (found === wanted) return "current";
  if (!found.split("\n").includes(`# honsha:${name}`)) return "foreign";
  writeFileSync(file, wanted, { mode: 0o755 });
  return "updated";
}
