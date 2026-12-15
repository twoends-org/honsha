// What the commands share to know where they are: the project that has joined, and the work of the current branch.

import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { git } from "./git.ts";
import { isObject } from "./json.ts";
import { findProjectRoot, PROFILE_FILE } from "./paths.ts";
import { readProfile, type Profile } from "./profile.ts";
import { isTranscriptPath, type Relay, relayedMessage, relayIn, type Writer, writtenBy } from "./transcript.ts";
import { askedChanges, isApproved, nameOfBranch, parseWork, WORK_FOLDER } from "./work.ts";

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

export interface WorkBase {
  /** The commit that the work's branch starts from, or null where the default branch is no branch here. */
  commit: string | null;
  /** The branch that it was taken on: the default one, or origin's, as `origin/main`. */
  branch: string;
  /** What the command that took it prints of it, or null where there is nothing to say. */
  line: string | null;
}

/**
 * The base of the work's branch: the commit where it leaves the default branch, from which every gate and choice of a
 * command reads the change. The person merges on the host, and the local default branch follows only when a work is
 * opened: a work that brought in since what the host merged would otherwise read it as its own. So the base is taken on
 * origin's branch, as the last fetch left it, where that holds the local one and is ahead of it. It reads refs alone and
 * fetches nothing: a command that judges a change does not reach the network. Where the two have parted, the local
 * one is read, and the person is told. A command takes it once, and hands its commit to every place that reads the
 * change.
 */
export function workBase(root: string, defaultBranch: string): WorkBase {
  const local = `refs/heads/${defaultBranch}`;
  const remote = `refs/remotes/origin/${defaultBranch}`;
  const from = (ref: string): string | null => git(root, "merge-base", "HEAD", ref);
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
    `and may hold as the work's own what origin/${defaultBranch} brought in: tell the person, who brings the two together`;
  return { commit: from(local), branch: defaultBranch, line };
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
 * `base` is the work's, as `workBase` gives it.
 */
export function sinceApproval(root: string, base: string, work: CurrentWork): SinceApproval | null {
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

// The rounds of review that failed since the person last wrote in the session. No command sets the count back but
// from a message that the session's transcript says the person typed, or one of theirs that another session relays
// and that its transcript says they typed after the last of those rounds (below), so that the plugin gives the session
// no way to grant itself one more round.
const FAILED_ALONE = "failed-rounds-alone";

export function failedAlone(root: string): number {
  settleHeard(root);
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
// that waits for it: `honsha work check` that passes, and the record of an assessment. A message that the session's
// transcript says the person typed, and that came while that commit waited, makes of it the commit that they answered
// on, and so does one of theirs that another session relays and that its transcript says they typed after the commit
// became ready (below); `honsha work close` closes that commit alone. No command writes the second file but from such
// a message, so that the plugin gives the session no way to say yes for the person.
//
// Each file holds the commit on its first line and, after it, the lines of the work's `Verification` that the check's
// gates gave on that commit, which the person's word carries with the commit: a commit names one tree, so the close
// takes them, and runs no gate again. The record of an assessment runs no gate and writes the commit alone, as a
// version of the plugin before this did: the close then runs the gates.
const AWAITED = "awaited-commit";
const ANSWERED = "answered-commit";

/**
 * This commit is ready for the person: their next message is their word on it, and none that came before. `verified`
 * holds the lines of what the check's gates verified on it, and none where nothing ran on it.
 */
export function awaitWord(root: string, head: string, verified: string[] = []): void {
  settleHeard(root);
  forgetHeard(root);
  mkdirSync(stateFolder(root), { recursive: true });
  writeFileSync(join(stateFolder(root), AWAITED), [head, ...verified].map((line) => `${line}\n`).join(""));
}

/** Whether this commit was ready for the person, and waits for their word still. */
export function awaitsWord(root: string, head: string): boolean {
  return awaitedCommit(stateFolder(root)) === head;
}

/** The lines of a file of the person's word, the commit first, or null where there is no such file. */
function wordFile(state: string, name: string): string[] | null {
  const file = join(state, name);
  return existsSync(file) ? readFileSync(file, "utf8").replaceAll("\r\n", "\n").trimEnd().split("\n") : null;
}

/** The commit that waits for the person's word, or null. */
function awaitedCommit(state: string): string | null {
  return wordFile(state, AWAITED)?.[0]?.trim() ?? null;
}

/** Whether the person wrote in the session after this commit was ready for them. */
export function answeredOn(root: string, head: string): boolean {
  settleHeard(root);
  return wordFile(stateFolder(root), ANSWERED)?.[0]?.trim() === head;
}

/**
 * What the check's gates verified on this commit, where it is the one that the person answered on, as the lines of
 * the work's `Verification`; none where they verified nothing there, as where the record of an assessment made it
 * ready, or where the person answered on another commit.
 */
export function verifiedOn(root: string, head: string): string[] {
  settleHeard(root);
  const [commit, ...verified] = wordFile(stateFolder(root), ANSWERED) ?? [];
  return commit?.trim() === head ? verified : [];
}

/**
 * When this commit became ready for the person, where it is the one that they answered on: the time of the file that
 * waited for their word, which their word keeps, in milliseconds. None where they answered on another commit.
 */
export function readyAt(root: string, head: string): number | null {
  return answeredOn(root, head) ? writtenAt(join(stateFolder(root), ANSWERED)) : null;
}

/**
 * A check of the work begins: what waited for the person's word and what they answered, with what an earlier check
 * verified, belong to no commit until this one passes, so that a check that fails leaves the close nothing to take.
 * The messages are read first: one of the person's still counts for the rounds that failed alone.
 */
export function dropWord(root: string): void {
  settleHeard(root);
  for (const file of [AWAITED, ANSWERED]) rmSync(join(stateFolder(root), file), { force: true });
}

/** The work is closed: what waited, what was answered and what was heard belong to no other. */
export function forgetAnswer(root: string): void {
  for (const file of [AWAITED, ANSWERED]) rmSync(join(stateFolder(root), file), { force: true });
  forgetHeard(root);
}

// A close that was cut short, or whose push failed, is run again and goes on from where it stopped, with no new word
// of the person's: the work's file says that it is closed. The file is the author's to write, so what it says is not
// enough: the close writes down the file that it left and the commit that it verified, and goes on only from that
// file, over that commit. No other command writes it, and opening the work again takes it away. Its name holds a
// full stop, which no work's name does: the shell guard knows the file by its name.
const CLOSED = "closed-work.mark";

const closedFile = (work: string, text: string): string =>
  `${work} ${createHash("sha256").update(text.replaceAll("\r\n", "\n")).digest("hex")}`;

/** `honsha work close` is about to leave this work's file with this text, having verified this commit. */
export function recordClose(root: string, work: string, text: string, verified: string): void {
  mkdirSync(stateFolder(root), { recursive: true });
  writeFileSync(join(stateFolder(root), CLOSED), `${closedFile(work, text)} ${verified}\n`);
}

/**
 * The commit that `honsha work close` verified when it left this work's file with this text in this folder, or null
 * where the file is not the one that it left.
 */
export function closedByCommand(root: string, work: string, text: string): string | null {
  const file = join(stateFolder(root), CLOSED);
  if (!existsSync(file)) return null;
  const mark = readFileSync(file, "utf8").trim();
  const verified = mark.slice(mark.lastIndexOf(" ") + 1);
  return mark === `${closedFile(work, text)} ${verified}` && /^[0-9a-f]{40,}$/.test(verified) ? verified : null;
}

/** The work is open again: what the close left is no longer what closes it. */
export function forgetClose(root: string): void {
  rmSync(join(stateFolder(root), CLOSED), { force: true });
}

// The person's word is a message of theirs. The platform starts the hook of the person's message for every message,
// theirs and those that it sends itself, a prompt that a session scheduled for itself among them, and tells it of
// none who wrote it: it writes that in the session's transcript, after the hook has run. So the hook notes a message
// that comes while the word is awaited, with the commit that waited then and how much of the transcript was written;
// and what reads or changes the word first settles the notes, by what the transcript holds past that point. Each note
// is a file of its own, named by the message's id, so that hooks that run at once lose none. The newest twenty are
// read, and older ones dropped unread.
const HEARD = "heard-messages";
const HEARD_MOST = 20;

/** A message, as its hook got it: its id, its session's transcript, and how many bytes the transcript held then. */
export interface Heard {
  prompt: string;
  transcript: string;
  from: number;
}

/**
 * A message came. It is noted where the person's word is awaited: a commit waits for it, or rounds failed alone.
 * `heard` is null where the platform gave the hook nothing by which the message can be read. An id that is noted
 * already keeps its first note: a notice that comes inside a turn gets the turn's id, and its later point in the
 * transcript would pass over the line of the message that started the turn.
 */
export function noteHeard(root: string, heard: Heard | null): void {
  const state = stateFolder(root);
  const awaited = awaitedCommit(state);
  if (awaited === null && !existsSync(join(state, FAILED_ALONE))) return;
  const folder = join(state, HEARD);
  mkdirSync(folder, { recursive: true });
  const note = join(folder, heard?.prompt ?? `unread-${randomUUID()}`);
  try {
    writeFileSync(note, `${JSON.stringify({ ...heard, awaited })}\n`, { flag: "wx" });
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error;
  }
}

interface Settled {
  writer: Writer;
  /** The commit that waited for the person's word when the message came. */
  awaited: string | null;
  /** When the person wrote, where the message relays their word from another session; null for one of this session. */
  at: number | null;
  /** Why a message that relays the person's word is not theirs, or null. */
  refused: string | null;
}

/** What a note says, read by its transcript, and where it relays the person's word, by the other session's. */
function settledOf(note: string, numbers: string[] | null): Settled {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(note, "utf8"));
  } catch {
    // Settled meanwhile by another command, or cut short: nothing is read of it.
    return { writer: "unknown", awaited: null, at: null, refused: null };
  }
  if (!isObject(parsed)) return { writer: "unknown", awaited: null, at: null, refused: null };
  const { prompt, transcript, from, awaited } = parsed;
  const waited = typeof awaited === "string" ? awaited : null;
  if (typeof prompt !== "string" || typeof transcript !== "string" || typeof from !== "number")
    return { writer: "unknown", awaited: waited, at: null, refused: null };
  const writer = writtenBy(transcript, prompt, from);
  const relay = writer === "other" ? relayIn(transcript, prompt, from) : null;
  if (relay === null) return { writer, awaited: waited, at: null, refused: null };
  return { ...relayedWord(transcript, relay, numbers), awaited: waited };
}

// A message of another session's may relay the person's word: its body holds the line of `honsha relay`, which names a
// message of theirs in that session's transcript. That message is their word where the transcript is one of a session
// of this machine, beside this session's, and says that a person wrote it and that it names the work; and, below, that
// they wrote it after the moment that it answers. A message that cannot be read yet stays noted and is read again: it
// is not one of which this session's transcript does not tell who sent it, since another session did. Why the newest
// relay is not the person's word, unread included, is kept for the close, which says it, until a word of theirs is
// taken, a new wait or a close.
const REFUSED = "relay-refused";

const UNREAD = "the message that it names cannot be read in that session's transcript, yet";

const BEFORE_READY = "the person wrote the message that it names before the check made this commit ready";

const BEFORE_FAILED = "the person wrote the message that it names before the last round of the review failed";

/**
 * Whether a path is a transcript beside this session's: a `.jsonl` file in a folder of the folder that holds this
 * session's folder, as the platform keeps the sessions of a machine. A path that a message gives is read nowhere else.
 */
function besideOwn(own: string, other: string): boolean {
  if (!isTranscriptPath(own) || !isTranscriptPath(other)) return false;
  const path = relative(dirname(dirname(resolve(own))), resolve(other));
  const parts = path.split(/[\\/]/);
  return !isAbsolute(path) && parts.length === 2 && parts.every((part) => part !== "" && part !== "..");
}

/** Whether a text names the work by one of its numbers, as a number of its own. */
function namesWork(text: string, numbers: string[]): boolean {
  return numbers.some((number) => new RegExp(`(?<!\\d)${number}(?!\\d)`).test(text));
}

/**
 * The numbers that name the work of the current branch: its own, and that of the entry of the hub's backlog that it
 * carries out, both as its file writes them. Null where the branch is no work's.
 */
function workNumbers(root: string): string[] | null {
  let work: CurrentWork;
  try {
    work = currentWork(root);
  } catch {
    // No work's branch, or its file is missing: a relay names nothing here, and is read again where it does.
    return null;
  }
  const own = /^\d+/.exec(work.name)?.[0];
  const backlog = parseWork(work.text).header.get("Backlog")?.trim();
  return [own, backlog].filter((number): number is string => number !== undefined && /^\d+$/.test(number));
}

/** A relay that is not the person's word, and why. */
const refusal = (why: string): Omit<Settled, "awaited"> => ({ writer: "other", at: null, refused: why });

/** What the message that a relay names says, as the transcript of the session where it was written holds it. */
function relayedWord(own: string, relay: Relay, numbers: string[] | null): Omit<Settled, "awaited"> {
  if (!besideOwn(own, relay.transcript))
    return refusal("it names a file that is not a session's transcript beside this session's");
  if (numbers === null) return { writer: "unknown", at: null, refused: null };
  const said = relayedMessage(relay.transcript, relay.id);
  if (said === null) return { writer: "unknown", at: null, refused: UNREAD };
  if (said.writer !== "person") return refusal("the message that it names was not written by a person");
  if (!namesWork(said.text, numbers))
    return refusal(`the message that it names does not name the work: ${numbers.join(" or ")}`);
  return { writer: "person", at: said.at, refused: null };
}

/**
 * The moments that the person's word answers, as the files of the word were last written: the commit that waits, and
 * when it became ready; when the last round of the review failed alone.
 */
interface Moments {
  awaited: string | null;
  ready: number | null;
  failed: number | null;
}

const writtenAt = (file: string): number | null => statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? null;

function momentsOf(state: string): Moments {
  return {
    awaited: awaitedCommit(state),
    ready: writtenAt(join(state, AWAITED)),
    failed: writtenAt(join(state, FAILED_ALONE)),
  };
}

/**
 * What a message of the person's answers: the commit that waits, where it waited when the message came, and the rounds
 * that failed alone. One of this session's came after them, as it was noted while they waited; one that another session
 * relays came after them where the person wrote it later.
 */
function answers(heard: { awaited: string | null; at: number | null }, moments: Moments): [boolean, boolean] {
  const after = (moment: number | null): boolean => moment !== null && (heard.at === null || heard.at > moment);
  return [moments.awaited !== null && heard.awaited === moments.awaited && after(moments.ready), after(moments.failed)];
}

/**
 * A word relayed from another session, as the moments that wait for it take it. One that does not answer the commit
 * that waits says so, though it answers the rounds that failed alone, which it then sets back; one that answers
 * nothing is not the person's word.
 */
function timed(settled: Settled, moments: Moments): Settled {
  if (settled.writer !== "person" || settled.at === null) return settled;
  const [commit, rounds] = answers(settled, moments);
  if (commit) return settled;
  const why = moments.awaited !== null ? BEFORE_READY : moments.failed !== null && !rounds ? BEFORE_FAILED : null;
  return { ...settled, writer: rounds ? "person" : "other", refused: why };
}

/**
 * Reads who wrote the messages noted: one of the person's is their word, one of another's is dropped, and one that
 * the transcript does not tell of yet stays. Gives how many stay.
 */
function settleHeard(root: string): number {
  const state = stateFolder(root);
  const folder = join(state, HEARD);
  if (!existsSync(folder)) return 0;
  const notes = readdirSync(folder)
    .map((name) => join(folder, name))
    .map((note) => ({ note, time: statSync(note, { throwIfNoEntry: false })?.mtimeMs ?? 0 }))
    .toSorted((one, other) => other.time - one.time)
    .map(({ note }) => note);
  for (const older of notes.slice(HEARD_MOST)) rmSync(older, { force: true });
  const numbers = workNumbers(root);
  const moments = momentsOf(state);
  const read = notes.slice(0, HEARD_MOST).map((note) => ({ note, ...timed(settledOf(note, numbers), moments) }));
  const theirs = read.filter(({ writer }) => writer === "person");
  if (theirs.length > 0) heardPerson(root, theirs);
  // The newest message that is the person's word, or that relays it and is refused, says whether one is refused now.
  const newest = read.find(({ writer, refused }) => writer === "person" || refused !== null);
  if (newest?.refused) writeFileSync(join(state, REFUSED), `${newest.refused}\n`);
  else if (newest !== undefined) rmSync(join(state, REFUSED), { force: true });
  for (const { note, writer } of read) if (writer !== "unknown") rmSync(note, { force: true });
  return read.filter(({ writer, refused }) => writer === "unknown" && refused === null).length;
}

/** How many messages came while the word was awaited, of which the transcript does not tell who wrote them. */
export function unreadMessages(root: string): number {
  return settleHeard(root);
}

/** Why the last message that relayed the person's word since the commit became ready is not theirs, or null. */
export function refusedRelay(root: string): string | null {
  settleHeard(root);
  const file = join(stateFolder(root), REFUSED);
  return existsSync(file) ? readFileSync(file, "utf8").trim() : null;
}

/** What was noted before belongs to no later word. */
function forgetHeard(root: string): void {
  rmSync(join(stateFolder(root), HEARD), { recursive: true, force: true });
  rmSync(join(stateFolder(root), REFUSED), { force: true });
}

/**
 * The person wrote, as these messages say: the rounds that failed before they wrote are no longer the session's
 * alone, and the commit that waits has their word where it waited when the message came and they wrote after it
 * became ready, with what was verified on it.
 */
function heardPerson(root: string, heard: { awaited: string | null; at: number | null }[]): void {
  const state = stateFolder(root);
  const moments = momentsOf(state);
  const answered = heard.map((each) => answers(each, moments));
  if (answered.some(([, rounds]) => rounds)) rmSync(join(state, FAILED_ALONE), { force: true });
  if (!existsSync(join(state, AWAITED)) || !answered.some(([commit]) => commit)) return;
  // A rename keeps the file's time, which is when the commit became ready: the close reads there when the development
  // ended, `readyAt`.
  renameSync(join(state, AWAITED), join(state, ANSWERED));
}

/**
 * The person wrote in the session: the rounds that failed before are no longer the session's alone, and a commit that
 * waits for their word has it.
 */
export function personWrote(root: string): void {
  heardPerson(root, [{ awaited: awaitedCommit(stateFolder(root)), at: null }]);
}
