import assert from "node:assert/strict";
import { readdirSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { sharedStateFolder } from "./project.ts";
import { recordSession, transcriptOfSession } from "./sessions.ts";
import { commitFile, isolateGit, mustGit, temporaryFolder, temporaryRepository } from "./testing.ts";

isolateGit();

const repository = (): string => {
  const folder = temporaryRepository();
  commitFile(folder, "honsha.json", "{}\n");
  return folder;
};

test("the transcript that a session writes is read back by its id, from any worktree of the repository", () => {
  const root = repository();
  const transcript = join(temporaryFolder(), "one.jsonl");
  assert.equal(transcriptOfSession(root, "s-1"), null);
  recordSession(root, "s-1", transcript);
  assert.equal(transcriptOfSession(root, "s-1"), transcript);
  const worktree = join(temporaryFolder(), "tree");
  mustGit(root, "worktree", "add", "-b", "work/0001-a", worktree);
  assert.equal(transcriptOfSession(worktree, "s-1"), transcript);
  // A later message of the session that names another transcript, as after the platform moved it.
  const moved = join(temporaryFolder(), "two.jsonl");
  recordSession(worktree, "s-1", moved);
  assert.equal(transcriptOfSession(root, "s-1"), moved);
  assert.equal(transcriptOfSession(root, "s-2"), null);
});

test("an id that cannot name a file, and a record that names no transcript, are refused", () => {
  const root = repository();
  const transcript = join(temporaryFolder(), "one.jsonl");
  for (const id of ["", "a/b", "..", "a b", "x".repeat(101)]) {
    assert.throws(() => recordSession(root, id, transcript), /session/, id);
    assert.equal(transcriptOfSession(root, id), null, id);
  }
  for (const path of ["one.jsonl", join(temporaryFolder(), "one.json")]) {
    assert.throws(() => recordSession(root, "s-1", path), /transcript/, path);
  }
  recordSession(root, "s-1", transcript);
  const record = join(sharedStateFolder(root), "session-transcripts", "s-1");
  for (const text of ["", "one.jsonl\n", `${transcript}.txt\n`]) {
    writeFileSync(record, text);
    assert.equal(transcriptOfSession(root, "s-1"), null, text);
  }
});

test("the newest twenty sessions are kept", () => {
  const root = repository();
  const folder = join(sharedStateFolder(root), "session-transcripts");
  for (let count = 0; count < 22; count += 1) {
    recordSession(root, `s-${count}`, join(temporaryFolder(), "one.jsonl"));
    // Each later than the one before, whatever the clock of the file system gives.
    const time = new Date(Date.UTC(2026, 11, 14, 12, count));
    utimesSync(join(folder, `s-${count}`), time, time);
  }
  recordSession(root, "s-22", join(temporaryFolder(), "one.jsonl"));
  const kept = readdirSync(folder);
  assert.equal(kept.length, 20);
  for (const gone of ["s-0", "s-1", "s-2"]) assert.equal(kept.includes(gone), false, gone);
  assert.equal(kept.includes("s-22"), true);
});
