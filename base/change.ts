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
 * The base of the work that HEAD holds, by the rule of `flow`: a command does not call this, but asks `start` of the
 * keeper, since without `flow` a change begins elsewhere. It is the commit where the work leaves the default branch. What
 * is merged on the host reaches the local default branch later, and a branch that
 * brought it in since would otherwise read it as its own. So the base is taken on origin's branch, as the last fetch
 * left it, where that holds the local one and is ahead of it; and where HEAD is on the default branch itself, whose own
 * commits are then the change. It reads refs alone and fetches nothing: a command that judges a change does not reach
 * the network. Where the two have parted, the local one is read, and the person is told. A command takes it once, and
 * hands its commit to every place that reads the change.
 */
export function baseOf(root: string, defaultBranch: string): Base {
  const local = `refs/heads/${defaultBranch}`;
  const remote = `refs/remotes/origin/${defaultBranch}`;
  const from = (ref: string): string | null => git(root, "merge-base", "HEAD", ref);
  if (git(root, "branch", "--show-current") === defaultBranch && git(root, "rev-parse", "--verify", "--quiet", remote))
    return { commit: from(remote), branch: `origin/${defaultBranch}`, line: null };
  // Where origin's branch is missing, or holds nothing that the local one lacks, as where the local one is missing.
  const behind = Number(git(root, "rev-list", "--count", `${local}..${remote}`) ?? 0);
  if (behind === 0) return { commit: from(local), branch: defaultBranch, line: null };
  const lag = `${defaultBranch} is ${behind} commit${behind === 1 ? "" : "s"} behind origin/${defaultBranch}`;
  if (git(root, "merge-base", "--is-ancestor", local, remote) !== null) {
    const line = `warning  ${lag}, as the last fetch left it: the change is read from origin/${defaultBranch}`;
    return { commit: from(remote), branch: `origin/${defaultBranch}`, line };
  }
  const line =
    `warning  ${lag} and cannot simply follow it, as the last fetch left them: the change is read from ${defaultBranch}, ` +
    `and may hold as its own what origin/${defaultBranch} brought in: tell the person, who brings the two together`;
  return { commit: from(local), branch: defaultBranch, line };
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
