// What the hooks share: how one reads its input, by where it prints, which project it guards, and how one that can
// refuse ends.

import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { git } from "./git.ts";
import { isObject } from "./json.ts";
import { holderOf, holdsProfile, judgedRoot } from "./paths.ts";
import { printed } from "./text.ts";

/** All that a hook prints leaves by these two, whoever wrote the words in it. */
export const tell = (text: string): void => void process.stdout.write(printed(text));
export const tellError = (words: string): void => void process.stderr.write(printed(`honsha: ${words}\n`));

/**
 * Null for anything but one JSON object, a read that fails included. The parser's error is never given: it quotes a
 * piece of the text, and what a hook says reaches the session in the plugin's voice.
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
 * The folder of the profile that guards `folder`, or null: the project's or, for a repository or worktree with no
 * profile at its top, that of the repository's main folder, since its worktrees share branches, remotes, configuration
 * and git's own folder. Git may write the main folder in another form than Node.js: compare it with no path.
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

/** A `.git` in the folder answers without a start of git, which a session would wait for at each of its actions. */
export const isInGit = (root: string): boolean =>
  existsSync(join(root, ".git")) || git(root, "rev-parse", "--git-dir") !== null;

/**
 * Null where the hook's own folder is not guarded: without the input the guard knows no other of the session's.
 * `cannot` is what it cannot do, as "read this command".
 */
export function unreadRefusal(cannot: string): string | null {
  const root = guardedRoot(process.cwd());
  if (root === null || !isInGit(root)) return null;
  return `the platform gave this hook an input that is no JSON object, so it cannot ${cannot}, and refuses it. Tell the person: the plugin cannot read what this version of Claude Code gives its hooks.`;
}

/**
 * A reason ends the hook with code 2 and goes to stderr, which the platform gives to the session; null lets the call
 * through. An error of the hook itself stops nothing: it ends with code 1, and is shown after `failed`.
 */
export function endHook(failed: string, refusal: () => string | null): void {
  try {
    const reason = refusal();
    if (reason !== null) {
      tellError(reason);
      process.exitCode = 2;
    }
  } catch (error) {
    tellError(`${failed}: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
