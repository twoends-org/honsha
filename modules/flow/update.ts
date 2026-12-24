// `honsha work update` and `honsha work clear`: what the person merged brought into the open work, and what merged
// works left cleared.

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { git, mustGit, mustGitNames, tryGit } from "../../base/git.ts";
import type { Merge } from "../../base/module.ts";
import { PROFILE_FILE } from "../../base/paths.ts";
import { type Log, projectAt } from "../../base/project.ts";
import { modulesOn } from "../../base/registry.ts";
import { shownName } from "../../base/text.ts";
import { currentWork } from "./current.ts";
import { catchUp, clearMerged } from "./merged.ts";
import { isClosed } from "./work-file.ts";

/**
 * `honsha work clear`: brings the default branch to where the host has it, and clears what merged works left here.
 * It is run from a folder other than a merged work's worktree, once the session that worked there is archived, which
 * may leave the worktree on no branch: a folder that a program stands in cannot be removed on Windows, and the one
 * that runs the command never is.
 */
export function workClear(folder: string, log: Log): void {
  const { root, profile } = projectAt(folder);
  if (git(root, "rev-parse", "--verify", "--quiet", `refs/heads/${profile.defaultBranch}`) === null) {
    throw new Error(
      `\`${profile.defaultBranch}\`, the default branch that ${PROFILE_FILE} names, is not a branch here, so nothing is cleared: the person corrects \`defaultBranch\` there`,
    );
  }
  catchUp(root, profile, log);
  if (clearMerged(root, profile.defaultBranch, log) === 0) {
    log("nothing to clear: no merged work left a branch or a worktree here");
  }
}

/** What a work goes through again once the default branch is in it: its change is read from a new base. */
const JUDGED_AGAIN = "`honsha work check` runs again, and says what else the change needs";

/** A version of a file that a merge left in conflict, as git holds it: its mode and its blob. */
interface Stage {
  mode: string;
  blob: string;
}

/** The files that a merge left in conflict, by their path from the top of the repository, each with its versions by stage. */
function unmergedFiles(root: string): Map<string, Map<number, Stage>> {
  const files = new Map<string, Map<number, Stage>>();
  // `:/` names the whole repository, whatever folder of it the project's root is.
  for (const entry of mustGitNames(root, "ls-files", "--unmerged", "--full-name", "--", ":/")) {
    const [, mode = "", blob = "", stage = "", path = ""] = /^(\d+) ([0-9a-f]+) ([123])\t(.+)$/s.exec(entry) ?? [];
    const stages = files.get(path) ?? new Map<number, Stage>();
    stages.set(Number(stage), { mode, blob });
    files.set(path, stages);
  }
  return files;
}

/**
 * Mends what it can of the conflicts that a merge left: the files that a module knows how to mend, each a plain file
 * on both sides, which it writes and stages. Gives a line for each conflict that is left,
 * with its reason where it has one: the session resolves them.
 */
function mendConflicts(root: string, merges: Merge[], log: Log): string[] {
  // Git names a file from the top of the repository, and the project's root may be a folder inside it.
  const prefix = mustGit(root, "rev-parse", "--show-prefix");
  const left: string[] = [];
  for (const [path, stages] of unmergedFiles(root)) {
    const shown = shownName(path);
    const fromRoot = path.startsWith(prefix) ? path.slice(prefix.length) : null;
    // The version that both sides had, the work's and the one brought in: read where each is a plain file, never a
    // link, so that what is written in its place stays in the repository.
    const read = (number: number): string | null => {
      const stage = stages.get(number);
      return stage?.mode.startsWith("100") === true ? git(root, "cat-file", "blob", stage.blob) : null;
    };
    const [base, ours, theirs] = [read(1), read(2), read(3)];
    const how = fromRoot === null ? undefined : merges.find((each) => each.mends(root, fromRoot));
    const mended =
      how !== undefined && (base !== null || !stages.has(1)) && ours !== null && theirs !== null
        ? how.mend(base, ours, theirs)
        : null;
    if (fromRoot === null || how === undefined || mended === null) {
      left.push(shown);
      continue;
    }
    writeFileSync(join(root, fromRoot), mended.text);
    if (mended.unresolved !== null) {
      left.push(`${shown}: ${mended.unresolved}`);
      continue;
    }
    mustGit(root, "add", "--", fromRoot);
    log(`mended   ${shown}: ${how.said}`);
  }
  return left;
}

/**
 * How a merge that stopped is finished: git keeps the lines of its conflicts, as comments, in a message that is not
 * edited, unless it is told to strip them.
 */
const FINISH_MERGE = "`git add` it, then `git commit --no-edit --cleanup=strip`; or go back with `git merge --abort`";

/**
 * `honsha work update`: brings the default branch into the work's, with a merge and never a rebase, since the branch
 * may be pushed and nothing is forced: origin's, fetched first, where the profile names a host, and the local one
 * where it names none. A conflict that a module knows how to mend is mended; at any other, the merge
 * stops in progress, and each file is named. It pushes nothing: the close does.
 */
export function workUpdate(folder: string, log: Log): void {
  const { root, profile } = projectAt(folder);
  const work = currentWork(root);
  if (isClosed(work.text)) {
    throw new Error(
      `${work.path} is closed: \`honsha work reopen\` comes first, and its change to the work's file is committed before this`,
    );
  }
  if (git(root, "rev-parse", "--verify", "--quiet", "MERGE_HEAD") !== null) {
    throw new Error(`a merge is in progress: resolve each of its files, ${FINISH_MERGE}; then run this again`);
  }
  const uncommitted = mustGit(root, "status", "--porcelain");
  if (uncommitted !== "") {
    throw new Error(
      `there are changes that are not committed, and a merge over them could lose them: commit them first\n${uncommitted}`,
    );
  }
  const { defaultBranch, provider } = profile;
  const hosted = provider !== "none";
  // What git says of a fetch that failed is not shown: it may hold the address of origin, credentials and all.
  if (hosted && !tryGit(root, "fetch", "--quiet", "origin", defaultBranch).ok) {
    throw new Error("origin did not answer, so nothing was brought in: run this again once it does");
  }
  const from = hosted ? `origin/${defaultBranch}` : defaultBranch;
  const ref = hosted ? `refs/remotes/${from}` : `refs/heads/${from}`;
  if (git(root, "rev-parse", "--verify", "--quiet", ref) === null) {
    throw new Error(`${from} is not a branch here, so nothing was brought in`);
  }
  if (tryGit(root, "merge-base", "--is-ancestor", ref, "HEAD").ok) {
    log(`nothing to bring in: ${work.branch} holds ${from} already`);
    return;
  }
  const count = Number(mustGit(root, "rev-list", "--count", `HEAD..${ref}`));
  // Git's own message, as it writes it for a branch of origin's and for one of its own: the commit-msg hook lets it
  // through. The ref is given whole, so that no branch of the same name is taken for it.
  const message = `Merge ${hosted ? "remote-tracking " : ""}branch '${from}' into ${work.branch}`;
  const merged = tryGit(root, "merge", "--no-ff", "--no-edit", "--message", message, ref);
  if (!merged.ok) {
    if (git(root, "ls-files", "--unmerged", "--", ":/") === "") {
      const going = git(root, "rev-parse", "--verify", "--quiet", "MERGE_HEAD") !== null;
      throw new Error(
        `git did not make the merge${going ? ", which is in progress: go back with `git merge --abort`" : ""}\n${merged.output}`,
      );
    }
    const left = mendConflicts(
      root,
      modulesOn(profile).flatMap((module) => module.merges ?? []),
      log,
    );
    if (left.length > 0) {
      for (const line of left) log(`conflict ${line}`);
      throw new Error(
        `the merge of ${from} stops at ${left.length} conflict${left.length === 1 ? "" : "s"}: resolve each file named above so that it holds what both sides mean, ` +
          `${FINISH_MERGE}. Then ${JUDGED_AGAIN}`,
      );
    }
    const committed = tryGit(root, "commit", "--no-edit", "--cleanup=strip");
    if (!committed.ok) {
      throw new Error(
        `the conflicts are mended, and git did not commit the merge, which is in progress: go back with \`git merge --abort\`\n${committed.output}`,
      );
    }
  }
  log(`merged   ${from} into ${work.branch}: ${count} commit${count === 1 ? "" : "s"} brought in`);
  log("");
  log(`Next: the work's base moved to ${from}, so ${JUDGED_AGAIN}; then finish as before.`);
}
