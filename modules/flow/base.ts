// Where a work begins: the commit that its change is read from.

import type { Base } from "../../base/change.ts";
import { git } from "../../base/git.ts";

/**
 * The base of the work that HEAD holds. A command of another module asks `start` of the keeper
 * for it, since without `flow` a change begins elsewhere. It is the commit where the work leaves the default branch. What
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
