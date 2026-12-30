// `honsha work update` brings what the person merged into the open work, and `honsha work clear` clears what merged
// works left here, and then runs the commands of `publish`.

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { askingOrigin, git, mustGit, mustGitNames, tryGit } from "../../base/git.ts";
import type { ConflictMender } from "../../base/module.ts";
import { PROFILE_FILE } from "../../base/paths.ts";
import { type Log, projectAt } from "../../base/project.ts";
import { modulesOn } from "../../base/registry.ts";
import { asPath } from "../../base/text.ts";
import { currentWork } from "./current.ts";
import { catchUp, clearMerged } from "./merged.ts";
import { publishMerged } from "./published.ts";
import { isClosed } from "./work-file.ts";

/**
 * A worktree goes only where this is run from another folder and no program stands in it: Windows removes none in use,
 * and the one that runs the command never is.
 */
export function workClear(folder: string, log: Log): void {
  const project = projectAt(folder);
  const { root, profile } = project;
  if (git(root, "rev-parse", "--verify", "--quiet", `refs/heads/${profile.defaultBranch}`) === null) {
    throw new Error(
      `\`${profile.defaultBranch}\`, the default branch that ${PROFILE_FILE} names, is not a branch here, so nothing is cleared: the person corrects \`defaultBranch\` there`,
    );
  }
  catchUp(root, profile, log);
  if (clearMerged(root, profile.defaultBranch, log) === 0) {
    log("nothing to clear: no merged work left a branch or a worktree here");
  }
  // Last, since a command that fails ends this run.
  publishMerged(project, log);
}

const JUDGED_AGAIN = "`honsha work check` runs again, and says what else the change needs";

interface Stage {
  mode: string;
  blob: string;
}

/** By path from the repository's top, then by stage: 1 is what both sides had, 2 the work's, 3 what is brought in. */
function unmergedFiles(root: string): Map<string, Map<number, Stage>> {
  const files = new Map<string, Map<number, Stage>>();
  for (const entry of mustGitNames(root, "ls-files", "--unmerged")) {
    const [, mode = "", blob = "", stage = "", path = ""] = /^(\d+) ([0-9a-f]+) ([123])\t(.+)$/s.exec(entry) ?? [];
    const stages = files.get(path) ?? new Map<number, Stage>();
    stages.set(Number(stage), { mode, blob });
    files.set(path, stages);
  }
  return files;
}

/** Mends and stages what a module knows how to mend, and gives a line for each conflict that is left to the session. */
function mendConflicts(root: string, merges: ConflictMender[], log: Log): string[] {
  const left: string[] = [];
  for (const [path, stages] of unmergedFiles(root)) {
    const shown = asPath(path);
    // Only a plain file is read, never a link, so that what is written in its place stays in the repository.
    const read = (number: number): string | null => {
      const stage = stages.get(number);
      return stage?.mode.startsWith("100") === true ? git(root, "cat-file", "blob", stage.blob) : null;
    };
    const [base, ours, theirs] = [read(1), read(2), read(3)];
    const how = merges.find((each) => each.mends(root, path));
    const mended =
      how !== undefined && (base !== null || !stages.has(1)) && ours !== null && theirs !== null
        ? how.mend(base, ours, theirs)
        : null;
    if (how === undefined || mended === null) {
      left.push(shown);
      continue;
    }
    writeFileSync(join(root, path), mended.text);
    if (mended.unresolved !== null) {
      left.push(`${shown}: ${mended.unresolved}`);
      continue;
    }
    mustGit(root, "add", "--", path);
    log(`mended   ${shown}: ${how.said}`);
  }
  return left;
}

/** Without `--cleanup=strip` git keeps the lines of the conflicts, as comments, in a message that is not edited. */
const FINISH_MERGE = "`git add` it, then `git commit --no-edit --cleanup=strip`; or go back with `git merge --abort`";

/**
 * A merge and never a rebase, since the branch may be pushed already and nothing is forced. At a conflict that no
 * module can mend it throws, and leaves the merge in progress.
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
  if (hosted && !askingOrigin(root, ["fetch", "--quiet", "origin", defaultBranch]).ok) {
    throw new Error(
      "origin did not answer, so nothing was brought in: run this again once it does. Where it is only slow, the person runs `git fetch origin` by hand, which has no limit of time",
    );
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
  // The message that git itself would write, which the commit-msg hook lets through. The ref is given whole, so that no
  // branch of the same name is taken for it.
  const message = `Merge ${hosted ? "remote-tracking " : ""}branch '${from}' into ${work.branch}`;
  const merged = tryGit(root, "merge", "--no-ff", "--no-edit", "--message", message, ref);
  if (!merged.ok) {
    if (git(root, "ls-files", "--unmerged") === "") {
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
