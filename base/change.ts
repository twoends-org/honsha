// The change that is judged, as git holds it: the commit that it is read from, and what of it the gates and the
// reviewers read.

import { diffArgs, mustDiffNames, tryGit } from "./git.ts";
import type { Change } from "./module.ts";

export interface Base {
  /** Null where the default branch is no branch here. */
  commit: string | null;
  /** The default branch, or origin's, as `origin/main`. */
  branch: string;
  /** What the command that took it prints of it, or null where there is nothing to say. */
  line: string | null;
}

/**
 * As git takes paths: all but the author's account, which the reviewers do not read. The names of its files hold no
 * character that git would read as a pattern.
 */
export const pathsOf = ({ account }: Pick<Change, "account">): string[] => [
  ".",
  ...account.map((file) => `:(exclude)${file}`),
];

/**
 * A file that moved counts at both its places, so that one taken out of a sensitive path is seen. The names are as git
 * holds them, to match the patterns: quote one before you show it.
 */
export const changedFiles = (root: string, change: Change, head = "HEAD"): string[] =>
  mustDiffNames(root, "--name-only", "--no-renames", change.base, head, "--", ...pathsOf(change));

export function sameChange(root: string, change: Pick<Change, "account">, one: string, other: string): boolean {
  return tryGit(root, ...diffArgs(root, "--quiet", one, other, "--", ...pathsOf(change))).ok;
}
