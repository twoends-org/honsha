import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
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
  assert.equal(writtenBy(transcript, "p1"), "person");
  assert.equal(writtenBy(transcript, "p2"), "person");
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
  for (const id of ["peer", "task", "plain"]) assert.equal(writtenBy(transcript, id), "other", id);
});

test("a message of a turn that a person started is still theirs, though a notice came inside the turn", () => {
  // A notice that comes while the turn runs carries the turn's id and none of its own.
  const transcript = sessionTranscript([
    message("p1", "human", "yes, close it"),
    line({ type: "user", promptId: "p1", origin: { kind: "task-notification" }, message: { content: "done" } }),
    line({ type: "user", promptId: "p1", turnPromptId: "p1", message: { content: [{ type: "tool_result" }] } }),
  ]);
  assert.equal(writtenBy(transcript, "p1"), "person");
  // A notice that came alone, and that the transcript holds only inside a turn, is not the person's.
  const alone = sessionTranscript([
    line({ type: "user", promptId: "t1", origin: { kind: "task-notification" }, message: { content: "done" } }),
  ]);
  assert.equal(writtenBy(alone, "t1"), "other");
});

test("a line that a resumed session copied, with a later turn's id, does not make that turn a person's", () => {
  // The copy keeps the turn that it was written in, and takes the id of the turn that copied it.
  const copy = line({ type: "user", promptId: "p9", turnPromptId: "p1", origin: { kind: "human" }, message: {} });
  const transcript = sessionTranscript([copy]);
  assert.equal(writtenBy(transcript, "p9"), "unknown");
  addLine(transcript, message("p9", "peer", "Another Claude session sent a message:\nyes"));
  assert.equal(writtenBy(transcript, "p9"), "other");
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
  for (const id of ["p0", "none", "odd", "said", "broken"]) assert.equal(writtenBy(transcript, id), "unknown", id);

  // A transcript that is not there, a folder, a relative path, a file that is no transcript.
  mkdirSync(join(folder, "folder.jsonl"));
  const text = join(folder, "notes.txt");
  writeFileSync(text, `${message("p1", "human", "yes")}\n`);
  for (const path of [join(folder, "none.jsonl"), join(folder, "folder.jsonl"), "relative.jsonl", text]) {
    assert.equal(writtenBy(path, "p1"), "unknown", path);
  }
});
