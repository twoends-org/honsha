// What the person merged: the default branch brought to where the host has it, and the branches and worktrees that
// merged works left here cleared.

import { askingOrigin, diffArgs, git, gitValue, tryGit } from "../../base/git.ts";
import type { Log, Project } from "../../base/project.ts";
import { removeWorktree, type Worktree, worktrees } from "../../base/worktrees.ts";
import { BRANCH_PREFIX, nameOfBranch, WORK_FOLDER } from "./work-file.ts";
import { inParts } from "../../base/text.ts";

export const named = (file: string): string => file.replace(/\.md$/, "");

/** Patterns for `git for-each-ref`, which takes a folder's name for every ref below it. */
export const WORK_REFS = [`refs/heads/${BRANCH_PREFIX}`, `refs/remotes/origin/${BRANCH_PREFIX}`].map((ref) =>
  ref.slice(0, -1),
);

/**
 * A work that started behind the host would lack what the person merged there, and meet it later as a conflict. Throws
 * where the branch cannot simply follow: the person sorts that out.
 */
export function catchUp(root: string, { defaultBranch, provider }: Project["profile"], log: Log): void {
  if (provider === "none") return;
  const remote = `origin/${defaultBranch}`;
  if (!askingOrigin(root, ["fetch", "--quiet", "origin", defaultBranch]).ok)
    log(`warning  origin did not answer, so ${defaultBranch} may be behind it`);
  const local = `refs/heads/${defaultBranch}`;
  const behind = Number(git(root, "rev-list", "--count", `${local}..refs/remotes/${remote}`) ?? 0);
  if (behind === 0) return;
  // A branch that a folder has taken out moves in that folder, so that its files follow it. Either way it only goes
  // forward.
  const folder = folderOf(root, local);
  const followed =
    folder === null
      ? tryGit(root, "fetch", "--quiet", ".", `refs/remotes/${remote}:${local}`)
      : tryGit(folder, "merge", "--ff-only", `refs/remotes/${remote}`);
  if (!followed.ok) {
    throw new Error(
      `${defaultBranch} is ${behind} commit${behind === 1 ? "" : "s"} behind ${remote} and cannot simply follow it${folder === null ? "" : `, in ${folder}`}: tell the person, who brings the two together`,
    );
  }
  log(`updated  ${defaultBranch} to ${remote}`);
}

export function folderOf(root: string, ref: string): string | null {
  return worktrees(root)?.find((tree) => tree.branch === ref)?.folder ?? null;
}

export const unsure = (output: string): { unsure: string } => ({
  unsure: output.split("\n")[0]?.trim() || "git said nothing",
});

/**
 * `held` where every file that the branch's commits touched is on the default branch as at the branch's tip, as after a
 * squash or a rebase on the host; `not` also where they name no file, which shows no squash. The commits are asked and
 * not the two tips, since a merge of the two would pass over a commit that sets a line back or takes out a file that
 * the work added. `-c` has git name what a merge commit changed too.
 */
export function heldInOwnCommits(root: string, local: string, ref: string): "held" | "not" | { unsure: string } {
  const log = ["log", "-z", "-c", "--format=", "--name-only", "--no-renames", "--ignore-submodules=none"];
  log.push(`${local}..${ref}`);
  // As git wrote them: a name that begins or ends with a space is another file's once trimmed.
  const listed = gitValue(root, ...log);
  if (listed === null) return unsure(tryGit(root, ...log).output);
  const paths = [...new Set(listed.split("\0").filter((path) => path !== ""))];
  if (paths.length === 0) return "not";
  for (const group of inParts(paths.map((path) => `:(top,literal)${path}`))) {
    const same = tryGit(root, ...diffArgs(root, "--quiet", local, ref, "--", ...group));
    // Git ends a diff that finds a difference with an error and no word.
    if (!same.ok) return same.output === "" ? "not" : unsure(same.output);
  }
  return "held";
}

/**
 * Clears the worktree, the branch and origin's ref of each merged work, and gives the count of the lines written. What
 * cannot be cleared is a line `left`, and stops nothing.
 * A worktree on no branch is taken for a work's only at the branch's tip, where archiving the work's session leaves it:
 * at an older commit it could be one that a person keeps to look at the past. The branch goes after its worktree, so
 * that a worktree that stays is found again by it.
 */
export function clearMerged(root: string, defaultBranch: string, log: Log): number {
  let lines = 0;
  const say = (line: string): void => {
    lines += 1;
    log(line);
  };
  const local = `refs/heads/${defaultBranch}`;
  const tip = git(root, "rev-parse", "--verify", "--quiet", local);
  const files = git(root, "ls-tree", "-z", "--name-only", local, `${WORK_FOLDER}/`);
  // No work was merged, so what git may fail to list below does not matter.
  if (files === "") return lines;
  const trees = worktrees(root);
  const ofWorks = (which: "--merged" | "--no-merged") =>
    git(root, "for-each-ref", `${which}=${local}`, "--format=%(refname)%00%(objectname)", ...WORK_REFS);
  const merged = ofWorks("--merged");
  const notMerged = ofWorks("--no-merged");
  if (tip === null || files === null || trees === null || merged === null || notMerged === null) {
    say(`left     what merged works left: git could not read ${defaultBranch}, the works' branches or the worktrees`);
    return lines;
  }
  const detachedByCommit = new Map<string, Worktree[]>();
  for (const tree of trees) {
    if (tree.main || tree.branch !== null || tree.head === null) continue;
    detachedByCommit.set(tree.head, [...(detachedByCommit.get(tree.head) ?? []), tree]);
  }
  const done = new Set(
    files
      .split("\0")
      .filter((path) => path.endsWith(".md"))
      .map((path) => named(path.slice(WORK_FOLDER.length + 1))),
  );
  const refs = (listed: string) =>
    listed
      .split("\n")
      .filter((line) => line !== "")
      .map((line) => {
        const [ref = "", commit = ""] = line.split("\0");
        const branch = ref.replace(/^refs\/(?:heads|remotes\/origin)\//, "");
        const name = nameOfBranch(branch);
        return { ref, commit, branch, done: name !== null && done.has(name), own: ref.startsWith("refs/heads/") };
      })
      .filter((each) => each.done);

  const whole = refs(merged).map((each) => ({ ...each, held: `which ${defaultBranch} holds` }));
  const squashed: typeof whole = [];
  for (const each of refs(notMerged)) {
    const held = heldInOwnCommits(root, local, each.ref);
    if (held === "held") {
      squashed.push({ ...each, held: `whose changes ${defaultBranch} holds in commits of its own` });
      continue;
    }
    // Origin's ref of a work that stays is left without a line: the line of the branch here says it.
    if (!each.own) continue;
    const ahead = Number(git(root, "rev-list", "--count", `${local}..${each.ref}`) ?? 0);
    say(
      `left     ${each.branch}: its work is merged, and it holds ${ahead} commit${ahead === 1 ? "" : "s"} that ${defaultBranch} lacks` +
        (held === "not" ? "" : `; git could not say whether ${defaultBranch} holds its changes (${held.unsure})`),
    );
  }
  for (const { ref, commit, branch, own, held } of [...whole, ...squashed]) {
    if (!own) {
      const deleted = tryGit(root, "update-ref", "-d", ref, commit);
      say(deleted.ok ? `cleared  origin/${branch}, ${held}` : `left     origin/${branch}: ${deleted.output}`);
      continue;
    }
    const onIt = trees.find((each) => each.branch === ref);
    const atTip = onIt === undefined ? (detachedByCommit.get(commit) ?? []) : [];
    // They are taken for this work alone, whether they go or stay: another branch at the same commit is then cleared as
    // if no worktree stood there.
    if (onIt === undefined) detachedByCommit.delete(commit);
    if (atTip.length > 1 || (atTip.length === 1 && commit === tip)) {
      const why =
        atTip.length > 1
          ? "another worktree on no branch stands at that commit too, so which is the work's is not known"
          : `${defaultBranch} stands at that commit too, as where a work is opened`;
      for (const tree of atTip) {
        say(`left     the worktree ${tree.folder}, on no branch at the tip of ${branch}: ${why}`);
      }
      continue;
    }
    const tree = onIt ?? atTip[0];
    if (tree !== undefined) {
      const label = `the worktree ${tree.folder}, of ${branch}${onIt === undefined ? ", on no branch at its tip" : ""}`;
      const reason = removeWorktree(root, tree);
      if (reason !== null) {
        say(`left     ${label}: ${reason}`);
        continue;
      }
      say(`cleared  ${label}`);
    }
    // `-D` loses nothing: this run read that the default branch holds all that the branch changes. Git still refuses a
    // branch that a worktree has taken out.
    const deleted = tryGit(root, "branch", "--quiet", "-D", branch);
    say(deleted.ok ? `cleared  ${branch}, ${held}` : `left     ${branch}: ${deleted.output}`);
  }
  return lines;
}
