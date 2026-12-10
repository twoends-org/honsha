// What the commands share to know where they are: the project that has joined, and the work of the current branch.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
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

/**
 * The same folder for what outlives a worktree, or is read from another one: in the repository's own folder of git,
 * which every worktree shares. Outside a worktree the two are one.
 */
export function sharedStateFolder(root: string): string {
  const common = git(root, "rev-parse", "--git-common-dir");
  if (common === null) throw new Error(`${root} is not a git repository`);
  return resolve(root, common, "honsha");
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

// A close that was cut short, or whose push failed, is run again and goes on from where it stopped, with no new word
// of the person's: the work's file says that it is closed. The file is the author's to write, so what it says is not
// enough: the close writes down the file that it left, and goes on only from that one. No other command writes it.
const CLOSED = "closed-work";

const closeMark = (work: string, text: string): string =>
  `${work} ${createHash("sha256").update(text.replaceAll("\r\n", "\n")).digest("hex")}\n`;

/** `honsha work close` is about to leave this work's file with this text. */
export function recordClose(root: string, work: string, text: string): void {
  mkdirSync(stateFolder(root), { recursive: true });
  writeFileSync(join(stateFolder(root), CLOSED), closeMark(work, text));
}

/** Whether this work's file, with this text, is the one that `honsha work close` left in this folder. */
export function closedByCommand(root: string, work: string, text: string): boolean {
  const file = join(stateFolder(root), CLOSED);
  return existsSync(file) && readFileSync(file, "utf8") === closeMark(work, text);
}

// A session can schedule a message for itself: a wake, or a prompt that the platform sends it at a time. It reaches
// the hook of the person's message as plain text, with nothing that tells it from theirs. So the hook of the tools
// that schedule one writes its text down, and a message with that text is not the person's, in whatever session of
// the repository: a wake may reach a session under another name than the one it was scheduled under.
//
// Each text has a file of its own, named by the text and empty, so that hooks that run at once lose no note and a
// write that was stopped leaves none to misread; and no number of later notes puts an earlier one out.
const SCHEDULED = "scheduled";
/** A prompt that the platform repeats ends by itself after thirty days: an older note is of no message that may still come. */
const SCHEDULED_DAYS = 31;

/** Where a text's note is. In the repository's own folder of git, not a worktree's: a session may be woken in another. */
function noteOf(root: string, text: string): string {
  // The words, whatever space is between them and whatever does not show among them.
  const words = text.replace(/[\s\u200B\u2060\u180E]+/gu, " ").trim();
  return join(sharedStateFolder(root), SCHEDULED, createHash("sha256").update(words).digest("hex"));
}

/** A session scheduled a message with this text for itself. Written again, the note is of today. */
export function noteScheduled(root: string, text: string): void {
  const note = noteOf(root, text);
  mkdirSync(dirname(note), { recursive: true });
  writeFileSync(note, "");
  const now = new Date();
  utimesSync(note, now, now);
}

/** Whether a message is one that a session of the repository scheduled for itself, and that may still come. */
export function isScheduled(root: string, text: string): boolean {
  const noted = statSync(noteOf(root, text), { throwIfNoEntry: false });
  return noted !== undefined && Date.now() - noted.mtimeMs < SCHEDULED_DAYS * 86_400_000;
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
