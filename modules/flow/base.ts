// Where a work begins: the commit that its change is read from.

import type { Base } from "../../base/change.ts";
import { git } from "../../base/git.ts";

/**
 * The commit where the work on HEAD leaves the default branch, read from refs alone: a command that judges a change
 * does not reach the network. Origin's branch is taken where it is ahead of the local one, or a work that brought in
 * what was merged on the host would count it as its own; and on the default branch itself, whose own commits are then
 * the change.
 */
export function baseOf(root: string, defaultBranch: string): Base {
  const local = `refs/heads/${defaultBranch}`;
  const remote = `refs/remotes/origin/${defaultBranch}`;
  const from = (ref: string): string | null => git(root, "merge-base", "HEAD", ref);
  if (git(root, "branch", "--show-current") === defaultBranch && git(root, "rev-parse", "--verify", "--quiet", remote))
    return { commit: from(remote), branch: `origin/${defaultBranch}`, line: null };
  // Zero also where either branch is missing.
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
