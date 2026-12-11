import assert from "node:assert/strict";
import { mkdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { temporaryFolder } from "./testing.ts";
import { addLine, line, message, sessionTranscript } from "./transcript-testing.ts";
import { writtenBy } from "./transcript.ts";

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
    // A message with no origin: the first of a session that another session started, or one that a script gave.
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
