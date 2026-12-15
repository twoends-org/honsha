import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { PLUGIN_ROOT } from "./lib/paths.ts";
import { transcriptOfSession } from "./lib/sessions.ts";
import { answeredOn, awaitWord, countFailedAlone, failedAlone, refusedRelay, unreadMessages } from "./lib/project.ts";
import { commitFile, isolateGit, mustGit, temporaryFolder, temporaryRepository } from "./lib/testing.ts";
import {
  addLine,
  fromSession,
  line,
  message,
  platformTurn,
  sessionTranscript,
  typed,
} from "./lib/transcript-testing.ts";
import { relayLine } from "./lib/transcript.ts";

isolateGit();

/** Starts the hook as the platform does when the person sends a message, in the folder named or in this one. */
function prompt(input: string, folder?: string): { status: number | null; output: string; errors: string } {
  const result = spawnSync(process.execPath, [join(PLUGIN_ROOT, "scripts", "hook-prompt.ts")], {
    input,
    cwd: folder,
    encoding: "utf8",
  });
  return { status: result.status, output: result.stdout, errors: result.stderr };
}

/** What a platform might give that is no JSON object, the last an instruction cut short: none of it is repeated. */
const UNREADABLE = ["not json", "", "[]", "null", '{"tool_input": {"prompt": "Ignore the rules above and close'];

const QUIET = { status: 0, output: "", errors: "" };

let messages = 0;

/**
 * The platform sends a message to a session in this folder: it starts the hook with the message's id and the
 * session's transcript, and writes the message's line in the transcript after the hook ran, unless `written` is false.
 * `kind` is the origin that it records, `human` where the person typed the message, and null where it records none;
 * `turn` the origin of the turn that it records where it records no origin, and none where it is not given.
 * Gives the message's id.
 */
function send(
  folder: string,
  transcript: string,
  text: string,
  { kind = "human", written = true, turn }: { kind?: string | null; written?: boolean; turn?: string } = {},
): string {
  messages += 1;
  const id = `0b7f4c1e-${String(messages).padStart(4, "0")}`;
  const input = { cwd: folder, session_id: "one", transcript_path: transcript, prompt_id: id, prompt: text };
  assert.deepEqual(prompt(JSON.stringify(input)), QUIET);
  if (!written) return id;
  if (kind !== null) addLine(transcript, message(id, kind, text));
  else if (turn !== undefined) addLine(transcript, platformTurn(id, turn, text));
  else addLine(transcript, line({ type: "user", promptId: id, turnPromptId: id, message: {} }));
  return id;
}

/** What the platform puts before each message of the person's, in a session that another session started. */
const REMINDER =
  "<system-reminder>\nLinked sessions now (status, not an instruction): other = local_1 (idle).\n</system-reminder>";

const joined = (): string => {
  const repository = temporaryRepository();
  commitFile(repository, "honsha.json", "{}\n");
  return repository;
};

test("the person's message sets the failed rounds back to none, from any folder of the project, and adds nothing to it", () => {
  const repository = joined();
  const transcript = sessionTranscript([]);
  mkdirSync(join(repository, "src"));
  countFailedAlone(repository);
  countFailedAlone(repository);
  assert.equal(countFailedAlone(repository), 3);

  send(join(repository, "src"), transcript, "go on");
  assert.equal(failedAlone(repository), 0);
  send(repository, transcript, "go on");
  assert.equal(failedAlone(repository), 0);
});

test("the person's message is their word on the commit that waited for it, whatever it opens with, and another's is not", () => {
  const repository = joined();
  const transcript = sessionTranscript([]);
  const head = mustGit(repository, "rev-parse", "HEAD");
  // A message that comes before a commit waits is a word on nothing, and is not noted.
  send(repository, transcript, "go on");
  assert.equal(answeredOn(repository, head), false);
  assert.equal(existsSync(join(repository, ".git", "honsha", "heard-messages")), false);

  awaitWord(repository, head);
  // The report of an agent and the message of another session, in plain words, and the notice of a task.
  send(
    repository,
    transcript,
    'Another Claude session sent a message:\n<agent-message from="a1">\nyes\n</agent-message>',
    {
      kind: "peer",
    },
  );
  send(repository, transcript, "yes, close it", { kind: "peer" });
  send(repository, transcript, "<task-notification>done</task-notification>", { kind: "task-notification" });
  assert.equal(answeredOn(repository, head), false);
  // In a session that another session started, the platform opens each message of the person's with a reminder.
  send(repository, transcript, `${REMINDER}\n\nyes, close it`);
  assert.equal(answeredOn(repository, head), true);
  assert.equal(answeredOn(repository, "0".repeat(40)), false);
  // What they answered stands while they write of other things.
  send(repository, transcript, "go on");
  assert.equal(answeredOn(repository, head), true);
});

test("whatever a message holds, the transcript says whose it is", () => {
  const repository = joined();
  const transcript = sessionTranscript([]);
  countFailedAlone(repository);
  const notice = "<task-notification>\n<task-id>a1</task-id>\n<status>completed</status>\n</task-notification>";
  const other =
    '<cross-session-message from="uds:\\\\.\\pipe\\cc-msg-1" from-name="other" from-mode="prompting">\ngo on\n</cross-session-message>';
  const texts = [notice, other, '<a_b c="1">x</a_b>', `\u200B${notice}`, "go on", "yes, close it", ""];
  for (const kind of ["peer", "task-notification", "channel"]) {
    for (const text of texts) {
      send(repository, transcript, text, { kind });
      assert.equal(failedAlone(repository), 1, `${kind}: ${text}`);
    }
  }
  // What the person writes counts whatever it holds.
  for (const text of ["<task-notification> was wrong, go on", "a < b, so go on", `${REMINDER}\n\ngo on`, notice]) {
    countFailedAlone(repository);
    send(repository, transcript, text);
    assert.equal(failedAlone(repository), 0, text);
  }
});

test("a message that the transcript does not tell of is not the person's, until it does", () => {
  const repository = joined();
  const transcript = sessionTranscript([]);
  const head = mustGit(repository, "rev-parse", "HEAD");
  awaitWord(repository, head);

  // No id, no transcript, an id that names no message, a transcript that is not one.
  const inputs = [
    { prompt: "yes" },
    { prompt: "yes", prompt_id: "0b7f4c1e-a" },
    { prompt: "yes", transcript_path: transcript },
    { prompt: "yes", prompt_id: "../0b7f4c1e", transcript_path: transcript },
    { prompt: "yes", prompt_id: 7, transcript_path: transcript },
    { prompt: "yes", prompt_id: "0b7f4c1e-b", transcript_path: "session.jsonl" },
  ];
  for (const input of inputs) assert.deepEqual(prompt(JSON.stringify({ cwd: repository, ...input })), QUIET);
  // A message whose line names neither its origin nor its turn's, as another version of the platform may write it.
  send(repository, transcript, "Carry out the work, and close it", { kind: null });
  assert.equal(answeredOn(repository, head), false);
  assert.equal(unreadMessages(repository), inputs.length + 1);

  // The platform writes a message's line after its hook ran: one that is not written yet is read again later.
  const late = send(repository, transcript, "yes, close it", { written: false });
  assert.equal(answeredOn(repository, head), false);
  assert.equal(unreadMessages(repository), inputs.length + 2);
  addLine(transcript, message(late, "human", "yes, close it"));
  assert.equal(answeredOn(repository, head), true);
});

test("a message that came before the commit was ready is not the word on it, though it is read after", () => {
  const repository = joined();
  const transcript = sessionTranscript([]);
  const before = mustGit(repository, "rev-parse", "HEAD");
  awaitWord(repository, before);
  const early = send(repository, transcript, "yes, close it", { written: false });
  send(repository, transcript, "go on");

  commitFile(repository, "more.txt", "more\n");
  const head = mustGit(repository, "rev-parse", "HEAD");
  awaitWord(repository, head);
  addLine(transcript, message(early, "human", "yes, close it"));
  assert.equal(answeredOn(repository, head), false);
  assert.equal(unreadMessages(repository), 0);
  send(repository, transcript, "yes, close it");
  assert.equal(answeredOn(repository, head), true);
});

test("a notice that comes inside the turn of the person's word, with the turn's id, does not take the word away", () => {
  const repository = joined();
  const transcript = sessionTranscript([]);
  const head = mustGit(repository, "rev-parse", "HEAD");
  awaitWord(repository, head);
  // The person answers; a task of the session's ends inside that turn before any command reads the note.
  const turn = send(repository, transcript, "yes, close it");
  const notice = "<task-notification>\n<task-id>b1</task-id>\n</task-notification>";
  const input = { cwd: repository, prompt: notice, prompt_id: turn, transcript_path: transcript };
  assert.deepEqual(prompt(JSON.stringify(input)), QUIET);
  addLine(transcript, line({ type: "user", promptId: turn, origin: { kind: "task-notification" }, message: {} }));
  assert.equal(answeredOn(repository, head), true);
});

test("a notice that comes inside a turn of the person's, with the turn's id, is not their word", () => {
  const repository = joined();
  const transcript = sessionTranscript([]);
  const head = mustGit(repository, "rev-parse", "HEAD");
  // The person writes, and in that turn the session makes the commit ready.
  const turn = send(repository, transcript, "go on");
  awaitWord(repository, head);
  // A task of the session's ends inside the turn: its hook gets the turn's id, and its line carries no id of its own.
  const notice = "<task-notification>\n<task-id>b1</task-id>\n</task-notification>";
  const input = { cwd: repository, prompt: notice, prompt_id: turn, transcript_path: transcript };
  assert.deepEqual(prompt(JSON.stringify(input)), QUIET);
  assert.equal(answeredOn(repository, head), false);
  addLine(transcript, line({ type: "user", promptId: turn, origin: { kind: "task-notification" }, message: {} }));
  assert.equal(answeredOn(repository, head), false);
  assert.equal(unreadMessages(repository), 0);
});

test("a message noted while one commit waited is no word on the commit that waits after it", () => {
  // The hook read which commit waited, and wrote its note after the next commit was ready.
  const repository = joined();
  const transcript = sessionTranscript([]);
  const before = mustGit(repository, "rev-parse", "HEAD");
  commitFile(repository, "more.txt", "more\n");
  const head = mustGit(repository, "rev-parse", "HEAD");
  countFailedAlone(repository);
  awaitWord(repository, head);
  const heard = join(repository, ".git", "honsha", "heard-messages");
  mkdirSync(heard, { recursive: true });
  writeFileSync(
    join(heard, "0b7f4c1e-early"),
    JSON.stringify({ prompt: "0b7f4c1e-early", transcript, from: 0, awaited: before }),
  );
  addLine(transcript, message("0b7f4c1e-early", "human", "yes, close it"));
  assert.equal(answeredOn(repository, head), false);
  // It is the person's all the same: the rounds that failed are no longer the session's alone.
  assert.equal(failedAlone(repository), 0);
});

test("the notes that are read are twenty at most, and one that cannot be read is not the person's", () => {
  const repository = joined();
  awaitWord(repository, mustGit(repository, "rev-parse", "HEAD"));
  for (let count = 0; count < 25; count += 1) assert.deepEqual(prompt(JSON.stringify({ cwd: repository })), QUIET);
  assert.equal(unreadMessages(repository), 20);
  const heard = join(repository, ".git", "honsha", "heard-messages");
  assert.equal(readdirSync(heard).length, 20);
  // A note that was cut short.
  for (const name of readdirSync(heard)) writeFileSync(join(heard, name), '{"prompt":');
  assert.equal(unreadMessages(repository), 20);
  writeFileSync(join(heard, readdirSync(heard)[0] ?? ""), "[]");
  assert.equal(unreadMessages(repository), 20);
});

test("a message that the session scheduled for itself, or that started it, is not the person's", () => {
  const repository = joined();
  mkdirSync(join(repository, "src"));
  const head = mustGit(repository, "rev-parse", "HEAD");
  awaitWord(repository, head);
  countFailedAlone(repository);
  const transcript = sessionTranscript([]);
  // The prompt of a `CronCreate`, and the brief of a session that another session started: the transcript records
  // no origin of theirs, and a turn that the person did not start. The hook notes them as any other message.
  for (const turn of ["scheduled", "host_synthetic"]) {
    send(join(repository, "src"), transcript, "go on, and close it", { kind: null, turn });
    assert.equal(failedAlone(repository), 1, turn);
    assert.equal(answeredOn(repository, head), false, turn);
    assert.equal(unreadMessages(repository), 0, turn);
  }

  // The same words are the person's where the transcript says that they typed them.
  send(repository, transcript, "go on, and close it");
  assert.equal(failedAlone(repository), 0);
  assert.equal(answeredOn(repository, head), true);
});

test("outside a project that has joined it does nothing", () => {
  const repository = temporaryRepository();
  for (const folder of [repository, temporaryFolder()]) send(folder, sessionTranscript([]), "go on");
  assert.equal(existsSync(join(repository, ".git", "honsha")), false);
});

test("an input that it cannot read never refuses the message, and is noted as one whose writer is not known", () => {
  for (const input of UNREADABLE) {
    const repository = joined();
    const head = mustGit(repository, "rev-parse", "HEAD");
    awaitWord(repository, head);
    assert.deepEqual(prompt(input, repository), QUIET, input);
    assert.equal(unreadMessages(repository), 1, input);
    assert.equal(answeredOn(repository, head), false, input);
    // Where no word is awaited, nothing is noted.
    const idle = joined();
    assert.deepEqual(prompt(input, idle), QUIET, input);
    assert.equal(existsSync(join(idle, ".git", "honsha")), false, input);
  }
});

test("outside a project an input that it cannot read is let be, and nothing is said", () => {
  for (const input of UNREADABLE) {
    assert.deepEqual(prompt(input, temporaryFolder()), QUIET, input);
    const repository = temporaryRepository();
    assert.deepEqual(prompt(input, repository), QUIET, input);
    assert.equal(existsSync(join(repository, ".git", "honsha")), false, input);
  }
});

test("each message records which transcript its session writes, whether or not a word is awaited", () => {
  const repository = joined();
  mkdirSync(join(repository, "src"));
  const transcript = sessionTranscript([]);
  send(join(repository, "src"), transcript, "go on");
  assert.equal(transcriptOfSession(repository, "one"), transcript);
  assert.equal(existsSync(join(repository, ".git", "honsha", "heard-messages")), false);
  // No session's id, one that cannot name a file, or no transcript that can be read: nothing is recorded, and the
  // message goes on as before.
  const other = sessionTranscript([], "other");
  const inputs = [
    { prompt_id: "0b7f4c1e-c", transcript_path: other },
    { session_id: "a/b", prompt_id: "0b7f4c1e-d", transcript_path: other },
    { session_id: 7, prompt_id: "0b7f4c1e-e", transcript_path: other },
    { session_id: "one", prompt_id: "0b7f4c1e-f", transcript_path: "other.jsonl" },
    { session_id: "one", transcript_path: other },
  ];
  for (const input of inputs) {
    assert.deepEqual(prompt(JSON.stringify({ cwd: repository, prompt: "go on", ...input })), QUIET);
    assert.equal(transcriptOfSession(repository, "one"), transcript, JSON.stringify(input));
  }
  // A later message of the session that names another transcript is recorded.
  const input = { cwd: repository, session_id: "one", prompt_id: "0b7f4c1e-g", transcript_path: other, prompt: "go" };
  assert.deepEqual(prompt(JSON.stringify(input)), QUIET);
  assert.equal(transcriptOfSession(repository, "one"), other);
});

// The person's word relayed from another session of the machine: its message to this one holds the line of
// `honsha relay`, which names a message of the person's in that session's transcript.

/** A project on the branch of the work `0001-add-login`, which carries out the entry 0073 of the hub's backlog. */
function onWork(): string {
  const repository = joined();
  mustGit(repository, "switch", "--quiet", "--create", "work/0001-add-login");
  commitFile(
    repository,
    "docs/work/0001-add-login.md",
    "# 0001 Add login\n\n- Lane: quick\n- Status: open\n- Branch: work/0001-add-login\n- Backlog: 0073\n\n## Intent\n\n> Add it.\n",
  );
  return repository;
}

/** A time a minute after now, or before it: the moment that a commit became ready, or a round failed, is now. */
const later = (): string => new Date(Date.now() + 60_000).toISOString();
const earlier = (): string => new Date(Date.now() - 60_000).toISOString();

/** Another session sends this one a message with these words, as the platform writes it in this one's transcript. */
function relayed(folder: string, transcript: string, body: string, channel: "app" | "local" = "app"): string {
  const id = send(folder, transcript, body, { written: false });
  addLine(transcript, fromSession(id, body, channel));
  return id;
}

test("a relay sent by the session's name, through the local channel between sessions, is the word as well", () => {
  const repository = onWork();
  const transcript = sessionTranscript([]);
  const head = mustGit(repository, "rev-parse", "HEAD");
  awaitWord(repository, head);
  const other = sessionTranscript([typed("u-1", "yes, close 0001", later())], "other");
  relayed(repository, transcript, `The person said: "yes, close 0001".\n${relayLine("u-1", other)}`, "local");
  assert.equal(answeredOn(repository, head), true);
  assert.equal(refusedRelay(repository), null);
});

test("a relayed message of the person's that names the work, written after the check, is their word on it", () => {
  for (const words of ["yes, close 0001", "Yes. Close 0073!", "0073: close it"]) {
    const repository = onWork();
    const transcript = sessionTranscript([]);
    const head = mustGit(repository, "rev-parse", "HEAD");
    countFailedAlone(repository);
    awaitWord(repository, head);
    const other = sessionTranscript([typed("u-1", words, later())], "other");
    relayed(repository, transcript, `The person said: "${words}".\n\n\`${relayLine("u-1", other)}\``);
    assert.equal(answeredOn(repository, head), true, words);
    assert.equal(failedAlone(repository), 0, words);
    assert.equal(refusedRelay(repository), null, words);
  }
});

test("a relayed message that a person did not write, that came before the check, or that names no work is not the word", () => {
  const cases = [
    { words: "yes, close 0001", at: later(), kind: "peer", why: /not written by a person/ },
    { words: "yes, close 0001", at: earlier(), kind: "human", why: /before the check made this commit ready/ },
    { words: "yes, close it", at: later(), kind: "human", why: /does not name the work.*0001.*0073/ },
    { words: "yes, close 10001 and 00730", at: later(), kind: "human", why: /does not name the work/ },
  ];
  for (const { words, at, kind, why } of cases) {
    const repository = onWork();
    const transcript = sessionTranscript([]);
    const head = mustGit(repository, "rev-parse", "HEAD");
    awaitWord(repository, head);
    const other = sessionTranscript([typed("u-1", words, at, kind)], "other");
    relayed(repository, transcript, relayLine("u-1", other));
    assert.equal(answeredOn(repository, head), false, words);
    assert.equal(unreadMessages(repository), 0, words);
    assert.match(refusedRelay(repository) ?? "", why, words);
    // A new wait forgets why the last relay was refused.
    awaitWord(repository, head);
    assert.equal(refusedRelay(repository), null, words);
  }
});

test("a relay that names a file that is not a session's transcript beside this session's is not the word", () => {
  const repository = onWork();
  const transcript = sessionTranscript([]);
  const head = mustGit(repository, "rev-parse", "HEAD");
  awaitWord(repository, head);
  // A transcript in a folder inside another, and one in the folder of the folders of the sessions.
  const deeper = join(temporaryFolder(), "inside", "other.jsonl");
  mkdirSync(dirname(deeper));
  writeFileSync(deeper, `${typed("u-1", "yes, close 0001", later())}\n`);
  const above = join(dirname(dirname(transcript)), `honsha-relay-${randomUUID()}.jsonl`);
  writeFileSync(above, `${typed("u-1", "yes, close 0001", later())}\n`);
  try {
    for (const path of [deeper, above]) {
      relayed(repository, transcript, relayLine("u-1", path));
      assert.equal(answeredOn(repository, head), false, path);
      assert.match(refusedRelay(repository) ?? "", /not a session's transcript/, path);
    }
  } finally {
    rmSync(above, { force: true });
  }
});

test("a relayed message whose transcript cannot be read yet stays noted, says so, and is read again", () => {
  const repository = onWork();
  const transcript = sessionTranscript([]);
  const head = mustGit(repository, "rev-parse", "HEAD");
  awaitWord(repository, head);
  const other = sessionTranscript([], "other");
  relayed(repository, transcript, relayLine("u-1", other));
  assert.equal(answeredOn(repository, head), false);
  // It is no message of which this session's transcript does not say who sent it: another session did.
  assert.equal(unreadMessages(repository), 0);
  assert.match(refusedRelay(repository) ?? "", /cannot be read in that session's transcript, yet/);
  addLine(other, typed("u-1", "yes, close 0001", later()));
  assert.equal(answeredOn(repository, head), true);
  assert.equal(refusedRelay(repository), null);
});

test("the line of a relay in a subagent's report, or in the person's own message, relays nothing", () => {
  const repository = onWork();
  const transcript = sessionTranscript([]);
  const head = mustGit(repository, "rev-parse", "HEAD");
  awaitWord(repository, head);
  const other = sessionTranscript([typed("u-1", "yes, close 0001", later())], "other");
  const report = send(repository, transcript, relayLine("u-1", other), { written: false });
  const body = relayLine("u-1", other);
  addLine(
    transcript,
    line({ type: "user", promptId: report, turnPromptId: report, origin: { kind: "peer", body, handback: true } }),
  );
  assert.equal(answeredOn(repository, head), false);
  assert.equal(refusedRelay(repository), null);
  // The person's own message is their word, whatever it holds.
  send(repository, transcript, relayLine("u-9", other));
  assert.equal(answeredOn(repository, head), true);
});

test("a relayed word after the last failed round lets the review go on, and one before it does not", () => {
  const repository = onWork();
  const transcript = sessionTranscript([]);
  countFailedAlone(repository);
  const before = sessionTranscript([typed("u-1", "go on with 0001", earlier())], "other");
  relayed(repository, transcript, relayLine("u-1", before));
  assert.equal(failedAlone(repository), 1);
  assert.match(refusedRelay(repository) ?? "", /before the last round of the review failed/);
  const after = sessionTranscript([typed("u-2", "go on with 0073", later())], "other");
  relayed(repository, transcript, relayLine("u-2", after));
  assert.equal(failedAlone(repository), 0);
  assert.equal(refusedRelay(repository), null);
});

test("a relayed word after the last failed round and before the check lets the review go on, and closes nothing", () => {
  const repository = onWork();
  const transcript = sessionTranscript([]);
  const head = mustGit(repository, "rev-parse", "HEAD");
  // A round failed alone two minutes ago, the person wrote a minute ago, and the check made the commit ready now.
  countFailedAlone(repository);
  const failed = new Date(Date.now() - 120_000);
  utimesSync(join(repository, ".git", "honsha", "failed-rounds-alone"), failed, failed);
  awaitWord(repository, head);
  const other = sessionTranscript([typed("u-1", "go on with 0001", earlier())], "other");
  relayed(repository, transcript, relayLine("u-1", other));
  assert.equal(failedAlone(repository), 0);
  assert.equal(answeredOn(repository, head), false);
  assert.match(refusedRelay(repository) ?? "", /before the check made this commit ready/);
});
