// What follows the person's merge where the profile names commands of `publish`: they run once for a merge, and only in
// the clone where the work was closed, since everybody who works on a project clears what merged works left.

import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runAlone } from "../../base/alone.ts";
import { git, mustGit } from "../../base/git.ts";
import { PROFILE_FILE } from "../../base/paths.ts";
import { parseProfile } from "../../base/profile.ts";
import { type Log, type Project, sharedStateFolder } from "../../base/project.ts";
import { runPublishCommands } from "../../base/publish-commands.ts";
import { folded } from "../../base/text.ts";
import { folderOf } from "./merged.ts";
import { BRANCH_PREFIX, parseWork, WORK_FOLDER } from "./work-file.ts";

const marksFolder = (root: string): string => join(sharedStateFolder(root), "awaits-merge");

const closedAt = (text: string): string => parseWork(text).header.get("Closed") ?? "";

/** Marks a work that was closed here. Its worktree goes once it is merged, so every worktree shares the mark. */
export function awaitMerge(root: string, work: string, text: string): void {
  mkdirSync(marksFolder(root), { recursive: true });
  writeFileSync(join(marksFolder(root), work), closedAt(text));
}

function marksHere(root: string): string[] {
  try {
    return readdirSync(marksFolder(root));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

/** By when it was closed: a work that was opened again after a merge waits for the merge of its last close. */
function isMerged(root: string, local: string, work: string): boolean {
  const merged = git(root, "show", `${local}:${WORK_FOLDER}/${work}.md`);
  return merged !== null && closedAt(merged) === readFileSync(join(marksFolder(root), work), "utf8");
}

/** What is not committed in that folder is no part of what the person merged, and the commands would take it along. */
function folderOfMerged(root: string, defaultBranch: string, local: string): string {
  const isHere = mustGit(root, "rev-parse", "HEAD") === mustGit(root, "rev-parse", local);
  const folder = folderOf(root, local) ?? (isHere ? root : null);
  if (folder === null)
    throw new Error(`no folder has ${defaultBranch}: run \`git switch ${defaultBranch}\` where nothing is under way`);
  if (mustGit(folder, "status", "--porcelain") !== "")
    throw new Error(`${folder}, which has ${defaultBranch}, holds changes that are not committed: tell the person`);
  return folder;
}

/**
 * Null where each command did its part. The profile is the one of the branch that the works were merged into here:
 * origin's may hold what the person did not take.
 */
function whyNotRun(root: string, defaultBranch: string, local: string, log: Log): string | null {
  const text = git(root, "show", `${local}:./${PROFILE_FILE}`);
  try {
    const commands = text === null ? [] : parseProfile(text).publish;
    return commands.length === 0 ? null : runPublishCommands(folderOfMerged(root, defaultBranch, local), commands, log);
  } catch (error) {
    return (error as Error).message;
  }
}

/** The marks go only once every command did its part, so that a run that failed or was cut short is made again. */
export function publishMerged({ root, profile }: Project, log: Log): void {
  const { defaultBranch } = profile;
  // Where no profile was merged a work's branch may name itself, and nobody merged what it holds.
  if (folded(defaultBranch).startsWith(BRANCH_PREFIX)) return;
  const local = `refs/heads/${defaultBranch}`;
  const merged = (): string[] => marksHere(root).filter((work) => isMerged(root, local, work));
  if (merged().length === 0) return;
  const running = join(sharedStateFolder(root), "publish-running");
  const refusal =
    "another `honsha work clear` is at the commands of `publish`, so this one ran none: wait for its end, and run this again";
  runAlone(running, refusal, () => {
    // Another run may have ended since.
    const works = merged();
    if (works.length === 0) return;
    const problem = whyNotRun(root, defaultBranch, local, log);
    if (problem !== null)
      throw new Error(
        `${defaultBranch} holds the merged work, and the commands of \`publish\` did not all run. Once this is put right, \`honsha work clear\` runs them again from the first: ${problem}`,
      );
    for (const work of works) rmSync(join(marksFolder(root), work), { force: true });
  });
}
