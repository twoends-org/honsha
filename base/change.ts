// The change that is judged, as git holds it: the commit that it is read from, and what of it the gates and the
// reviewers read.

import { diffArgs, git, mustDiffNames, tryGit } from "./git.ts";
import type { Change } from "./module.ts";
import { PROFILE_FILE } from "./paths.ts";

export interface Base {
  /** The commit that the change starts from, or null where the default branch is no branch here. */
  commit: string | null;
  /** The branch that it was taken on: the default one, or origin's, as `origin/main`. */
  branch: string;
  /** What the command that took it prints of it, or null where there is nothing to say. */
  line: string | null;
}

/**
 * What of a change is read, as git takes paths: all of it but the author's account, which the reviewers do not read. A
 * name of an account's file holds no character that git would read as a pattern.
 */
export const pathsOf = ({ account }: Pick<Change, "account">): string[] => [
  ".",
  ...account.map((file) => `:(exclude)${file}`),
];

/**
 * The files that a change touches from its base to a commit, the author's account apart: the gates read this list, and
 * so does the choice of the reviewers. A file that moved counts at both its places, so that one taken out of a
 * sensitive path is seen. The profile counts only where the base holds one: the change that makes a project join brings
 * a profile, and changes none. The names are as git holds them, so that each matches the patterns that it should:
 * where one is shown, it is quoted.
 */
export function changedFiles(root: string, change: Change, head = "HEAD"): string[] {
  const paths = mustDiffNames(root, "--name-only", "--no-renames", change.base, head, "--", ...pathsOf(change));
  const isJoining =
    paths.includes(PROFILE_FILE) && git(root, "cat-file", "-e", `${change.base}:${PROFILE_FILE}`) === null;
  return isJoining ? paths.filter((path) => path !== PROFILE_FILE) : paths;
}

/** Whether two commits hold the same change, the author's account apart. */
export function sameChange(root: string, change: Pick<Change, "account">, one: string, other: string): boolean {
  return tryGit(root, ...diffArgs(root, "--quiet", one, other, "--", ...pathsOf(change))).ok;
}
