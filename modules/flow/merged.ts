// What the person merged: the default branch brought to where the host has it, and what the merged works left on this
// machine, their branches and their worktrees, cleared.

import { diffArgs, git, gitValue, tryGit } from "../../base/git.ts";
import type { Log, Project } from "../../base/project.ts";
import { removeWorktree, type Worktree, worktrees } from "../../base/worktrees.ts";
import { BRANCH_PREFIX, nameOfBranch, WORK_FOLDER } from "./work-file.ts";

export const named = (file: string): string => file.replace(/\.md$/, "");

/** Where the works' branches are, here and as origin has them: a pattern names the refs below a folder. */
export const WORK_REFS = [`refs/heads/${BRANCH_PREFIX}`, `refs/remotes/origin/${BRANCH_PREFIX}`].map((ref) =>
  ref.slice(0, -1),
);

/**
 * Brings the default branch here to where the host has it, before a work starts from it: a change that the person
 * merged on the host is otherwise missing from the work, and comes back as a conflict. The branch only follows the
 * person's own merge; where it cannot, the person sorts it out.
 */
export function catchUp(root: string, { defaultBranch, provider }: Project["profile"], log: Log): void {
  if (provider === "none") return;
  const remote = `origin/${defaultBranch}`;
  if (!tryGit(root, "fetch", "--quiet", "origin", defaultBranch).ok)
    log(`warning  origin did not answer, so ${defaultBranch} may be behind it`);
  const local = `refs/heads/${defaultBranch}`;
  const behind = Number(git(root, "rev-list", "--count", `${local}..refs/remotes/${remote}`) ?? 0);
  if (behind === 0) return;
  // The branch moves in the folder that has it taken out, which is this one or another worktree's: its files follow
  // it there. Where no folder has it, its name alone moves. Either way it only goes forward.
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

/** The folder, this one or another worktree's, that has a branch taken out, or null where none has. */
function folderOf(root: string, ref: string): string | null {
  return worktrees(root)?.find((tree) => tree.branch === ref)?.folder ?? null;
}

/**
 * The most signs of the paths that one git is given: Windows gives a program 32,767 for all its arguments, each quote
 * counting twice, and past them git is not started.
 */
const MOST_PATHS = 8_000;

/** The paths in groups, each within `MOST_PATHS` signs or of one path alone. */
function inGroups(paths: string[]): string[][] {
  const groups: string[][] = [];
  let signs = 0;
  for (const path of paths) {
    const last = groups.at(-1);
    if (last === undefined || signs + path.length > MOST_PATHS) {
      groups.push([path]);
      signs = path.length;
      continue;
    }
    last.push(path);
    signs += path.length;
  }
  return groups;
}

/** What git said where it could not answer, as a reason within a line: its first line. */
export const unsure = (output: string): { unsure: string } => ({
  unsure: output.split("\n")[0]?.trim() || "git said nothing",
});

/**
 * Whether the default branch holds, in commits of its own, all that a branch which it has not merged changes, as after
 * a squash or a rebase on the host: `held` where every file that a commit of the branch touched is on the default
 * branch as at the branch's tip, so that the branch's own commits are all that goes with it; `not` where one differs,
 * or where its commits name no file, as an empty one, and nothing shows a squash; or what git said, where it could not
 * answer. The commits are asked and not the two tips, since a merge of the two would pass over a commit that sets a
 * line back, or takes out a file that the work added. `-c` has git name what a merge commit changed from all its
 * parents too. Git names a path from the top of the repository and reads a pattern from the folder where it runs, which
 * may be a folder inside it: each path is given as it is written, from the top.
 */
export function heldInOwnCommits(root: string, local: string, ref: string): "held" | "not" | { unsure: string } {
  const log = [
    "log",
    "-z",
    "-c",
    "--format=",
    "--name-only",
    "--no-renames",
    "--ignore-submodules=none",
    "--no-relative",
  ];
  log.push(`${local}..${ref}`);
  // As git wrote them: a name that begins or ends with a space is another file's once trimmed.
  const listed = gitValue(root, ...log);
  if (listed === null) return unsure(tryGit(root, ...log).output);
  const paths = [...new Set(listed.split("\0").filter((path) => path !== ""))];
  if (paths.length === 0) return "not";
  for (const group of inGroups(paths.map((path) => `:(top,literal)${path}`))) {
    const same = tryGit(root, ...diffArgs(root, "--quiet", local, ref, "--", ...group));
    // Git ends a diff that finds a difference with an error and no word.
    if (!same.ok) return same.output === "" ? "not" : unsure(same.output);
  }
  return "held";
}

/**
 * Clears what merged works left here: a merged work's worktree, its branch, and origin's ref of it. A work is merged
 * where the default branch holds the work's file and the whole of its branch, or holds the file and all that the
 * branch changes in commits of its own, as after a squash: git is asked whether every file that the branch's commits
 * touched is on the default branch as at the branch's tip. One whose file it holds and of which that is not sure is
 * named and left. A work's worktree is the one that has its branch taken out, or, where none has, the one on no branch
 * at the branch's tip, as archiving the work's session leaves it: the tip is the work's own commit, where any older one
 * could be a worktree that a person keeps to look at the past. Where two stand there, or the default branch does too,
 * which is the work's is not known. The branch goes only after its worktree, so that a worktree that stays is found
 * again by it. What cannot be cleared is a line `left`, with the reason, and stops nothing. Gives the count of the
 * lines written.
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
  const trees = worktrees(root);
  // The works' branches here and origin's refs of them, which the default branch holds whole, or does not.
  const ofWorks = (which: "--merged" | "--no-merged") =>
    git(root, "for-each-ref", `${which}=${local}`, "--format=%(refname)%00%(objectname)", ...WORK_REFS);
  const merged = ofWorks("--merged");
  const notMerged = ofWorks("--no-merged");
  if (tip === null || files === null || trees === null || merged === null || notMerged === null) {
    say(`left     what merged works left: git could not read ${defaultBranch}, the works' branches or the worktrees`);
    return lines;
  }
  // The worktrees on no branch, but the main folder, by the commit that they stand on.
  const loose = new Map<string, Worktree[]>();
  for (const tree of trees) {
    if (tree.main || tree.branch !== null || tree.head === null) continue;
    loose.set(tree.head, [...(loose.get(tree.head) ?? []), tree]);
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
  // Those that the default branch holds in commits of its own are cleared as the merged ones are, after them.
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
    const atTip = onIt === undefined ? (loose.get(commit) ?? []) : [];
    // Those at the tip are this work's to judge alone, whether they go or stay: another branch at the same commit is
    // then cleared as where none stands, and this one, kept with what stays, finds it again.
    if (onIt === undefined) loose.delete(commit);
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
    // The plugin read in this run that the default branch holds the whole branch, or all that it changes; git refuses
    // one taken out anywhere.
    const deleted = tryGit(root, "branch", "--quiet", "-D", branch);
    say(deleted.ok ? `cleared  ${branch}, ${held}` : `left     ${branch}: ${deleted.output}`);
  }
  return lines;
}
