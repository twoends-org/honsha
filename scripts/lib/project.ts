// What the commands share to know where they are: the project that has joined, and the work of the current branch.

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { git } from "./git.ts";
import { findProjectRoot, PROFILE_FILE } from "./paths.ts";
import { readProfile, type Profile } from "./profile.ts";
import { askedChanges, isApproved, nameOfBranch, WORK_FOLDER } from "./work.ts";

export type Log = (line: string) => void;

export interface Project {
  root: string;
  profile: Profile;
}

export function projectAt(folder: string): Project {
  const root = findProjectRoot(folder);
  if (root === null) throw new Error(`no ${PROFILE_FILE} at or above ${folder}: run \`honsha init\` first`);
  return { root, profile: readProfile(root) };
}

export interface CurrentWork {
  /** `0007-add-login`: the name of the file, without its extension, and of the branch, without its prefix. */
  name: string;
  branch: string;
  /** The work's file, from the project's root, with forward slashes. */
  path: string;
  text: string;
}

export function currentWork(root: string): CurrentWork {
  const branch = git(root, "branch", "--show-current") ?? "";
  const name = nameOfBranch(branch);
  if (name === null)
    throw new Error(`${branch || "this"} is no work's branch: a work is opened with \`honsha work new\``);
  const path = `${WORK_FOLDER}/${name}.md`;
  if (!existsSync(join(root, path))) throw new Error(`${path} is missing, and it is the file of this branch's work`);
  return { name, branch, path, text: readFileSync(join(root, path), "utf8") };
}

export interface SinceApproval {
  /** The first commit of the work's branch whose file holds an approved plan, in short. */
  commit: string;
  /** What the work asks now and did not then, as `askedChanges` gives it. */
  changes: string[];
}

/**
 * What a work asks now that it did not ask when its plan was approved, or null where it asks the same, and in a work
 * with no approved plan. The approval is read where git holds it: in the first commit whose file has it, so that the
 * author of a change cannot word the criteria to fit what was built without the person and the reviewers seeing it.
 */
export function sinceApproval(root: string, defaultBranch: string, work: CurrentWork): SinceApproval | null {
  const base = git(root, "merge-base", defaultBranch, "HEAD");
  if (base === null) return null;
  const commits = git(root, "log", "--reverse", "--format=%H", `${base}..HEAD`, "--", work.path) ?? "";
  for (const commit of commits.split("\n").filter((each) => each !== "")) {
    const then = git(root, "show", `${commit}:${work.path}`);
    if (then === null || !isApproved(then)) continue;
    const changes = askedChanges(then, work.text);
    return changes.length === 0 ? null : { commit: commit.slice(0, 7), changes };
  }
  return null;
}

/** The folder where the plugin keeps a project's state that is never committed: inside git's own folder. */
export function stateFolder(root: string): string {
  const folder = git(root, "rev-parse", "--git-path", "honsha");
  if (folder === null) throw new Error(`${root} is not a git repository`);
  return resolve(root, folder);
}

// The rounds of review that failed since the person last wrote in the session. No command sets the count back: the
// hook of the person's own message does, so that the plugin gives the session no way to grant itself one more round.
const FAILED_ALONE = "failed-rounds-alone";

export function failedAlone(root: string): number {
  const file = join(stateFolder(root), FAILED_ALONE);
  const count = existsSync(file) ? Number(readFileSync(file, "utf8").trim()) : 0;
  return Number.isInteger(count) && count > 0 ? count : 0;
}

/** Counts one more failed round, and gives the new count. */
export function countFailedAlone(root: string): number {
  const count = failedAlone(root) + 1;
  mkdirSync(stateFolder(root), { recursive: true });
  writeFileSync(join(stateFolder(root), FAILED_ALONE), `${count}\n`);
  return count;
}

// The close of a work is on the person's word. A command that ends with "stop for their word" writes down the commit
// that waits for it: `honsha work check` that passes, and the record of an assessment. The hook of the person's own
// message makes of it the commit that they answered on, and `honsha work close` closes that commit alone. No command
// writes the second file, so that the plugin gives the session no way to say yes for the person.
const AWAITED = "awaited-commit";
const ANSWERED = "answered-commit";

/** This commit is ready for the person: their next message is their word on it. */
export function awaitWord(root: string, head: string): void {
  mkdirSync(stateFolder(root), { recursive: true });
  writeFileSync(join(stateFolder(root), AWAITED), `${head}\n`);
}

/** Whether the person wrote in the session after this commit was ready for them. */
export function answeredOn(root: string, head: string): boolean {
  const file = join(stateFolder(root), ANSWERED);
  return existsSync(file) && readFileSync(file, "utf8").trim() === head;
}

/** The work is closed: what waited and what was answered belong to no other. */
export function forgetAnswer(root: string): void {
  for (const file of [AWAITED, ANSWERED]) rmSync(join(stateFolder(root), file), { force: true });
}

/**
 * The person wrote in the session: the rounds that failed before are no longer the session's alone, and a commit that
 * waited for their word has it.
 */
export function personWrote(root: string): void {
  const state = stateFolder(root);
  rmSync(join(state, FAILED_ALONE), { force: true });
  const awaited = join(state, AWAITED);
  if (!existsSync(awaited)) return;
  writeFileSync(join(state, ANSWERED), readFileSync(awaited, "utf8"));
  rmSync(awaited);
}

// The machine's own folder for the plugin, which outlives the plugin's updates. The platform names it to the hooks
// alone, so the start hook writes it down here for the commands, which a session starts from its shell.
const MACHINE_FOLDER = "machine-folder";

export function recordMachineFolder(root: string, folder: string): void {
  mkdirSync(stateFolder(root), { recursive: true });
  writeFileSync(join(stateFolder(root), MACHINE_FOLDER), `${folder}\n`);
}

/** The machine's folder, or null where no session with the plugin has started in this repository yet. */
export function machineFolder(root: string): string | null {
  const file = join(stateFolder(root), MACHINE_FOLDER);
  const folder = existsSync(file) ? readFileSync(file, "utf8").trim() : "";
  return folder === "" ? null : folder;
}
