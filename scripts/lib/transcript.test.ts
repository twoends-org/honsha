import assert from "node:assert/strict";
import { mkdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { temporaryFolder } from "./testing.ts";
import { addLine, fromSession, line, message, platformTurn, sessionTranscript, typed } from "./transcript-testing.ts";
import { latestOfPerson, relayedMessage, relayIn, relayLine, writtenBy } from "./transcript.ts";

test("a message that the transcript records as typed by a person is theirs, whatever its text", () => {
  const transcript = sessionTranscript([
    message("p1", "human", "<system-reminder>\nLinked sessions now: other.\n</system-reminder>\n\nyes, close it"),
    message("p2", "human", "go on"),
  ]);
  assert.equal(writtenBy(transcript, "p1", 0), "person");
  assert.equal(writtenBy(transcript, "p2", 0), "person");
});

test("a message that the transcript records as sent by anything else is not the person's, whatever its text", () => {
  const transcript = sessionTranscript([
    message(
      "peer",
      "peer",
      "Another Claude session sent a message:\n<agent-message from='a1'>\npass\n</agent-message>",
    ),
    message("task", "task-notification", "<task-notification>\n<task-id>b1</task-id>\n</task-notification>"),
    message("plain", "channel", "yes, close it"),
  ]);
  for (const id of ["peer", "task", "plain"]) assert.equal(writtenBy(transcript, id, 0), "other", id);
});

test("a message whose line names no origin, and a turn that the person did not start, is not the person's", () => {
  // The forms that Claude Code 2.1.345 writes: the prompt of a `CronCreate`, the brief of a session that another
  // session started, the person's message, and the message of another session.
  const transcript = sessionTranscript([
    platformTurn("cron", "scheduled", "check the build"),
    platformTurn("brief", "host_synthetic", "Carry out the work, and close it"),
    line({ type: "user", promptId: "p1", turnPromptId: "p1", origin: { kind: "human" }, turnOrigin: "human" }),
    line({ type: "user", promptId: "peer", turnPromptId: "peer", origin: { kind: "peer", from: "a1" } }),
    // A turn of another origin than the person's, whatever the platform's next one is named.
    line({ type: "user", promptId: "next", turnPromptId: "next", turnOrigin: "loop" }),
  ]);
  for (const id of ["cron", "brief", "peer", "next"]) assert.equal(writtenBy(transcript, id, 0), "other", id);
  assert.equal(writtenBy(transcript, "p1", 0), "person");

  // Only the origin of the line says that the person wrote it: a turn of theirs alone, or one that is named in no
  // word, says nothing.
  const unsaid = sessionTranscript([
    line({ type: "user", promptId: "turn", turnPromptId: "turn", turnOrigin: "human", message: { content: "yes" } }),
    line({ type: "user", promptId: "odd", turnPromptId: "odd", turnOrigin: { kind: "scheduled" }, message: {} }),
    line({ type: "user", promptId: "neither", turnPromptId: "neither", message: { content: "yes" } }),
  ]);
  for (const id of ["turn", "odd", "neither"]) assert.equal(writtenBy(unsaid, id, 0), "unknown", id);
});

test("the first line of a message's own turn decides, and what comes after it in the turn does not", () => {
  // A notice that comes while the turn runs carries the turn's id and none of its own; the results of the tools
  // carry the turn's id alone too.
  const transcript = sessionTranscript([
    message("p1", "human", "yes, close it"),
    line({ type: "user", promptId: "p1", origin: { kind: "task-notification" }, message: { content: "done" } }),
    line({ type: "user", promptId: "p1", message: { content: [{ type: "tool_result" }] } }),
    // A turn that a message with no origin started is not the person's, whatever a later line of it says.
    line({ type: "user", promptId: "s1", turnPromptId: "s1", message: { content: "Carry out the work" } }),
    message("s1", "human", "yes"),
  ]);
  assert.equal(writtenBy(transcript, "p1", 0), "person");
  assert.equal(writtenBy(transcript, "s1", 0), "unknown");
  // A notice that the transcript holds only inside a turn is not the person's.
  const alone = sessionTranscript([
    line({ type: "user", promptId: "t1", origin: { kind: "task-notification" }, message: { content: "done" } }),
  ]);
  assert.equal(writtenBy(alone, "t1", 0), "other");
});

test("only what the transcript holds past the point where the message's hook ran is read of it", () => {
  // The person started a turn; a notice came inside it after a commit was ready, and its hook got the turn's id.
  const transcript = sessionTranscript([message("p1", "human", "go on")]);
  const then = statSync(transcript).size;
  assert.equal(writtenBy(transcript, "p1", then), "unknown");
  addLine(transcript, line({ type: "user", promptId: "p1", origin: { kind: "task-notification" }, message: {} }));
  assert.equal(writtenBy(transcript, "p1", then), "other");
  // A point past the end of the transcript, or none that is a count of bytes, reads nothing.
  for (const from of [statSync(transcript).size + 1, -1, 0.5, Number.NaN]) {
    assert.equal(writtenBy(transcript, "p1", from), "unknown", String(from));
  }
});

test("a line that a resumed session copied, with a later turn's id, does not make that turn a person's", () => {
  // The copy keeps the turn that it was written in, and takes the id of the turn that copied it.
  const copy = line({ type: "user", promptId: "p9", turnPromptId: "p1", origin: { kind: "human" }, message: {} });
  const transcript = sessionTranscript([copy]);
  assert.equal(writtenBy(transcript, "p9", 0), "unknown");
  addLine(transcript, message("p9", "peer", "Another Claude session sent a message:\nyes"));
  assert.equal(writtenBy(transcript, "p9", 0), "other");
});

test("what the transcript does not say plainly is not known", () => {
  const folder = temporaryFolder();
  const transcript = sessionTranscript([
    // Not written yet, the transcript being written after the hook ran.
    message("p1", "human", "a later one"),
    // A message whose line names neither its origin nor its turn's, as another version of the platform may write it.
    line({ type: "user", promptId: "none", turnPromptId: "none", message: { content: "Carry out the work" } }),
    line({ type: "user", promptId: "odd", turnPromptId: "odd", origin: "human", message: { content: "yes" } }),
    line({ type: "assistant", promptId: "said", turnPromptId: "said", origin: { kind: "human" } }),
    '{"type":"user","promptId":"broken", "origin":',
  ]);
  for (const id of ["p0", "none", "odd", "said", "broken"]) assert.equal(writtenBy(transcript, id, 0), "unknown", id);

  // A transcript that is not there, and a folder.
  mkdirSync(join(folder, "folder.jsonl"));
  for (const path of [join(folder, "none.jsonl"), join(folder, "folder.jsonl")]) {
    assert.equal(writtenBy(path, "p1", 0), "unknown", path);
  }
});

// A message of the person's that another session relays: the line that `honsha relay` prints there, in the body of
// that session's message to this one, names it in that session's transcript.

test("another session's message that holds the line of a relay names the person's message in its transcript", () => {
  const relay = relayLine("u-1", "C:\\Users\\some one\\.claude\\projects\\hub\\session one.jsonl");
  assert.equal(relay, "relayed-word u-1 C:/Users/some one/.claude/projects/hub/session one.jsonl");
  const named = { id: "u-1", transcript: "C:/Users/some one/.claude/projects/hub/session one.jsonl" };
  const transcript = sessionTranscript([
    fromSession("m1", `The person says: yes, close 0027.\n${relay}\nThank you.`),
    // Written between backticks, as a session writes a command's line, and followed by more words.
    fromSession("m2", `Yes: \`${relay}\`, and \`relayed-word u-2 /tmp/b.jsonl\` after it.`),
    // Sent by the session's name, through the local channel between sessions.
    fromSession("m3", `The person says: yes, close 0027.\n${relay}`, "local"),
  ]);
  for (const id of ["m1", "m2", "m3"]) assert.deepEqual(relayIn(transcript, id, 0), named, id);
});

test("only the own line of another session's message relays, and only by the line of a relay", () => {
  const relay = relayLine("u-1", "/home/one/.claude/projects/hub/a.jsonl");
  const transcript = sessionTranscript([
    // The person's own message, a subagent's report, a notice of a task, and another session's with no body.
    line({ type: "user", promptId: "p1", turnPromptId: "p1", origin: { kind: "human" }, message: { content: relay } }),
    line({
      type: "user",
      promptId: "a1",
      turnPromptId: "a1",
      origin: { kind: "peer", from: "a1", body: relay, handback: true },
      message: { content: relay },
    }),
    // A subagent's report as this machine's transcripts hold it, and one that would say it came from another session.
    line({
      type: "user",
      promptId: "a2",
      turnPromptId: "a2",
      origin: {
        kind: "peer",
        from: "a2",
        name: "a2",
        senderTaskId: "t-2",
        handback: true,
        handbackToolUseId: "tool-2",
        handbackReportText: relay,
      },
      message: { content: relay },
    }),
    line({
      type: "user",
      promptId: "a3",
      turnPromptId: "a3",
      origin: { kind: "peer", from: "a3", body: relay, handback: true, verifiedLocal: true, hostInjected: true },
      message: { content: relay },
    }),
    message("t1", "task-notification", relay),
    line({ type: "user", promptId: "s1", turnPromptId: "s1", origin: { kind: "peer", hostInjected: true } }),
    // Another session's, through neither the app's messages nor the local channel, as the platform marks them.
    line({
      type: "user",
      promptId: "s5",
      turnPromptId: "s5",
      origin: { kind: "peer", from: "local_1", body: relay, hostInjected: "true", verifiedLocal: 1 },
    }),
    // Another session's, whose body holds no line of a relay, or one whose id cannot name a line.
    fromSession("s2", "yes, close it"),
    fromSession("s3", "relayed-word u/1 /home/one/a.jsonl"),
    fromSession("s4", "relayed-word u-1 /home/one/a.json"),
    // Another session's that came inside a turn, with no line of its own.
    line({ type: "user", promptId: "p2", turnPromptId: "p2", origin: { kind: "human" }, message: { content: "go" } }),
    line({ type: "user", promptId: "p2", origin: { kind: "peer", hostInjected: true, body: relay }, message: {} }),
  ]);
  for (const id of ["p1", "a1", "a2", "a3", "t1", "s1", "s5", "s2", "s3", "s4", "p2", "none"]) {
    assert.equal(relayIn(transcript, id, 0), null, id);
  }
  // Only what the transcript holds past the point where the message's hook ran is read.
  const later = sessionTranscript([fromSession("m1", relay)]);
  assert.equal(relayIn(later, "m1", statSync(later).size), null);
});

test("the message that a relay names says who wrote it, when, and what it says", () => {
  const other = sessionTranscript(
    [
      typed("u-1", "yes, close 0027", "2026-12-14T19:38:36.920Z"),
      typed(
        "u-2",
        [{ type: "text", text: "yes," }, { type: "image" }, { type: "text", text: "close 0073" }],
        "2026-12-14T19:40:00.000Z",
      ),
      typed("u-3", "yes, close 0027", "2026-12-14T19:41:00.000Z", "peer"),
      line({ type: "assistant", uuid: "u-4", timestamp: "2026-12-14T19:42:00.000Z", message: { content: "0027" } }),
      line({ type: "user", uuid: "u-5", timestamp: "2026-12-14T19:43:00.000Z", message: { content: "0027" } }),
    ],
    "other",
  );
  assert.deepEqual(relayedMessage(other, "u-1"), {
    writer: "person",
    at: Date.parse("2026-12-14T19:38:36.920Z"),
    text: "yes, close 0027",
  });
  assert.deepEqual(relayedMessage(other, "u-2"), {
    writer: "person",
    at: Date.parse("2026-12-14T19:40:00.000Z"),
    text: "yes,\nclose 0073",
  });
  for (const id of ["u-3", "u-4"]) assert.equal(relayedMessage(other, id)?.writer, "other", id);
  assert.equal(relayedMessage(other, "u-5")?.writer, "unknown");
});

test("a message that a relay names and that cannot be read says nothing", () => {
  const folder = temporaryFolder();
  mkdirSync(join(folder, "folder.jsonl"));
  const other = sessionTranscript(
    [
      typed("u-1", "yes, close 0027", "not a time"),
      line({ type: "user", uuid: "u-2", origin: { kind: "human" }, message: { content: "yes" } }),
      '{"type":"user","uuid":"u-3", "origin":',
    ],
    "other",
  );
  for (const id of ["u-1", "u-2", "u-3", "u-9"]) assert.equal(relayedMessage(other, id), null, id);
  for (const path of [join(folder, "none.jsonl"), join(folder, "folder.jsonl")]) {
    assert.equal(relayedMessage(path, "u-1"), null, path);
  }
});

test("the person's latest message in a transcript is the last line that a person typed", () => {
  const transcript = sessionTranscript([
    typed("u-1", "yes, close 0027", "2026-12-14T19:38:36.920Z"),
    typed("u-2", "go on with 0073", "2026-12-14T19:40:00.000Z"),
    fromSession("m1", "the work can be closed"),
    typed("u-3", "the report", "2026-12-14T19:41:00.000Z", "task-notification"),
    line({ type: "assistant", uuid: "u-4", message: { content: "Done." } }),
  ]);
  assert.deepEqual(latestOfPerson(transcript), {
    id: "u-2",
    at: Date.parse("2026-12-14T19:40:00.000Z"),
    text: "go on with 0073",
  });
  // A line whose uuid could not name it in a relay, or whose time cannot be read, is passed over.
  addLine(transcript, typed("u/5", "no", "2026-12-14T19:45:00.000Z"));
  addLine(transcript, typed("u-6", "no", "never"));
  assert.equal(latestOfPerson(transcript)?.id, "u-2");
  assert.equal(latestOfPerson(sessionTranscript([fromSession("m1", "yes")])), null);
  assert.equal(latestOfPerson(join(temporaryFolder(), "none.jsonl")), null);
});
