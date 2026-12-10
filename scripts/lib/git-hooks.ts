// The git hooks of a project. The pre-push guard refuses a push to the default branch and a force push; the commit
// check refuses a commit whose first line is not in the form of Conventional Commits; the secret check refuses a
// commit in which gitleaks finds a secret. Git does not clone hooks, so `honsha init` places them and every session's
// start places them again where they are missing or old.

import { lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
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
  /** Another hook is there, the repository's own, which the plugin does not touch until the person chose. */
  | "foreign"
  /** Written in the place of the repository's own, which is gone: the person chose so. */
  | "replaced"
  /** Written where the repository's own was, which is kept beside it and runs after it: the person chose so. */
  | "integrated"
  /** The repository keeps its hooks elsewhere (`core.hooksPath`), which the plugin does not touch. */
  | "hooks-path"
  | "not-a-repository";

/** How a hook is found by whoever brings no choice of the person's. */
export type FoundHook = Exclude<HookState, "replaced" | "integrated">;

/** What the person chose for a hook of the repository's own that is where the plugin's goes. */
export const OWN_HOOK_CHOICES = ["replace", "integrate"] as const;
export type OwnHookChoice = (typeof OWN_HOOK_CHOICES)[number];

/** The name under which a hook of the repository's own is kept beside the plugin's, whose text runs it by that name. */
export const ownHookName = (name: HookName): string => `${name}.own`;

/**
 * Has the plugin's hook in place, and says how it found the place. A hook that is not the plugin's is the
 * repository's own: it stays as it is unless `own` says what the person chose for it.
 */
export function ensureHook(root: string, name: HookName): FoundHook;
export function ensureHook(root: string, name: HookName, own?: OwnHookChoice): HookState;
export function ensureHook(root: string, name: HookName, own?: OwnHookChoice): HookState {
  const hooks = git(root, "rev-parse", "--git-path", "hooks");
  if (hooks === null) return "not-a-repository";
  if (git(root, "config", "--get", "core.hooksPath")) return "hooks-path";

  const wanted = readFileSync(hookTemplate(name), "utf8");
  const folder = resolve(root, hooks);
  const file = join(folder, name);
  const there = lstatSync(file, { throwIfNoEntry: false });
  if (there === undefined) {
    mkdirSync(folder, { recursive: true });
    place(file, wanted);
    return "placed";
  }
  // A link is the repository's own whatever it points to, a file that is not there included: the plugin's hook is a
  // file of its own, and what a link points to is shared with who knows what.
  const found = there.isSymbolicLink() ? null : readFileSync(file, "utf8");
  // Windows keeps no such mode, and git there runs a hook whatever it is: elsewhere git skips one that it cannot run.
  const runs = process.platform === "win32" || (there.mode & 0o111) !== 0;
  if (found === wanted && runs) return "current";
  if (found?.split("\n").includes(`# honsha:${name}`) === true) {
    place(file, wanted);
    return "updated";
  }
  if (own === undefined) return "foreign";
  if (own === "integrate") {
    const kept = join(folder, ownHookName(name));
    // One was kept before, and a third hook came after it: which of the two runs is the person's to say.
    if (lstatSync(kept, { throwIfNoEntry: false }) !== undefined) {
      throw new Error(
        `${ownHookName(name)} is there already, beside a ${name} hook that is not the plugin's: tell the person, who keeps one of the two`,
      );
    }
    renameSync(file, kept);
  }
  place(file, wanted);
  return own === "integrate" ? "integrated" : "replaced";
}

/**
 * Writes the plugin's hook as a new file that git runs. What was there is taken away first: written over, a link
 * would have the text go to the file that it points to, and a file would keep a mode under which git does not run it.
 */
function place(file: string, text: string): void {
  rmSync(file, { force: true });
  writeFileSync(file, text, { mode: 0o755 });
}
