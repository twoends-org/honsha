// What the hooks share: how one reads what the platform gives it, and how one that can refuse ends. The platform
// writes the input, and no person: a hook reads it through `readInput`, and each field it reads it checks itself. A
// guard that cannot read its input cannot judge the call, so in a project that has joined, and in a worktree without a
// profile of its repository, it refuses it.

import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { git } from "./git.ts";
import { isObject } from "./json.ts";
import { holderOf, holdsProfile, judgedRoot } from "./paths.ts";

/**
 * The one JSON object that the platform gave the hook on stdin, or null for anything else: no input, no JSON, a list,
 * `null`, or a read that fails. The parser's error is never given: it quotes a piece of the text, and what a hook says
 * reaches the session in the plugin's voice.
 */
export function readInput(): Record<string, unknown> | null {
  try {
    const input: unknown = JSON.parse(readFileSync(0, "utf8"));
    return isObject(input) ? input : null;
  } catch {
    return null;
  }
}

/**
 * The folder of the profile that a guard of the repository stands on from `folder`, or null where none: the project
 * that `judgedRoot` finds, or, where the repository or worktree that holds `folder` has no profile at its top, the main
 * folder of the repository that it shares, where that one holds one. Branches, remotes, configuration and git's own
 * folder are the repository's and no worktree's alone, so a worktree of a branch without a profile is guarded as its
 * main folder is. The main folder is the one that holds the common folder of git, where that is named `.git`; it is
 * only asked for its profile, and compared with no path. Git is asked only in a folder that is there.
 */
export function guardedRoot(folder: string): string | null {
  const root = judgedRoot(folder);
  if ((root !== null && holderOf(root) === null) || !existsSync(folder)) return root;
  const common = git(folder, "rev-parse", "--git-common-dir");
  if (common === null) return root;
  const shared = resolve(folder, common);
  const main = dirname(shared);
  return basename(shared) === ".git" && holdsProfile(main) ? main : root;
}

/**
 * Whether git holds this folder. A `.git` in it answers with no start of git, which a session would wait for at each
 * of its actions; git is asked where the folder is one inside its repository.
 */
export const isInGit = (root: string): boolean =>
  existsSync(join(root, ".git")) || git(root, "rev-parse", "--git-dir") !== null;

/**
 * A guard's refusal of an input that it cannot read, where the folder that the hook runs in is guarded, as
 * `guardedRoot` says, and null elsewhere: outside a project the plugin judges nothing. `cannot` says what the guard
 * cannot do without the input, as "read this command". Without the input the guard knows no folder of the session's
 * but its own.
 */
export function unreadRefusal(cannot: string): string | null {
  const root = guardedRoot(process.cwd());
  if (root === null || !isInGit(root)) return null;
  return `the platform gave this hook an input that is no JSON object, so it cannot ${cannot}, and refuses it. Tell the person: the plugin cannot read what this version of Claude Code gives its hooks.`;
}

/**
 * Ends the hook by what `refusal` gives: a reason ends it with code 2 and the reason on stderr, which the platform
 * gives to the session, and null lets through. An error of the hook itself stops nothing: it ends the hook with code
 * 1 and is shown, after `failed`, which says what failed and what goes on.
 */
export function endHook(failed: string, refusal: () => string | null): void {
  try {
    const reason = refusal();
    if (reason !== null) {
      process.stderr.write(`honsha: ${reason}\n`);
      process.exitCode = 2;
    }
  } catch (error) {
    process.stderr.write(`honsha: ${failed}: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
