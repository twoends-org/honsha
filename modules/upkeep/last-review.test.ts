import assert from "node:assert/strict";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { mustGit } from "../../base/git.ts";
import { sharedStateFolder } from "../../base/project.ts";
import { isolateGit, joinedProject, temporaryFolder } from "../../base/testing.ts";
import { lastUpkeepReview, recordUpkeepReview, upkeepDueLine } from "./last-review.ts";

isolateGit();

const [ONE, OTHER] = ["a".repeat(40), "b".repeat(40)];

const fileOf = (root: string): string => join(sharedStateFolder(root), "upkeep-review.json");

test("the last review is read back from any worktree of the clone, and a later one takes its place", () => {
  const root = joinedProject();
  assert.deepEqual(lastUpkeepReview(root), { state: "never" });
  const worktree = join(temporaryFolder(), "tree");
  mustGit(root, "worktree", "add", "--quiet", "-b", "work/0001-a", worktree);
  recordUpkeepReview(worktree, { date: "2026-12-01", commit: ONE });
  assert.deepEqual(lastUpkeepReview(root), { state: "made", date: "2026-12-01", commit: ONE });
  recordUpkeepReview(root, { date: "2026-12-22", commit: OTHER });
  assert.deepEqual(lastUpkeepReview(worktree), { state: "made", date: "2026-12-22", commit: OTHER });
  assert.equal(readFileSync(fileOf(root), "utf8"), `{"date":"2026-12-22","commit":"${OTHER}"}\n`);
});

test("a record that is not as the plugin writes it is said by its path, and the next review writes it anew", () => {
  const root = joinedProject();
  const file = fileOf(root);
  mkdirSync(dirname(file), { recursive: true });
  const wrong = [
    "",
    '{ "date": "2026-1',
    "[]",
    '{ "date": "2026-12-22" }',
    ...[
      { commit: ONE },
      { date: "2026-13-45", commit: ONE },
      { date: "2026-12-22 and more", commit: ONE },
      { date: 20261222, commit: ONE },
      { date: "2026-12-22", commit: "abcdef1" },
      { date: "2026-12-22", commit: "--output=x" },
      { date: "2026-12-22", commit: 12 },
    ].map((record) => JSON.stringify(record)),
  ];
  for (const text of wrong) {
    writeFileSync(file, text);
    const last = lastUpkeepReview(root);
    assert.ok(last.state === "unreadable", text);
    assert.ok(last.problem.startsWith(file.replaceAll("\\", "/")), last.problem);
    assert.match(last.problem, /The next review writes it anew$/);
  }
  recordUpkeepReview(root, { date: "2026-12-22", commit: ONE });
  assert.deepEqual(lastUpkeepReview(root), { state: "made", date: "2026-12-22", commit: ONE });
  // What the file system refuses to read stops nothing either: here a folder in the file's place.
  rmSync(file);
  mkdirSync(file);
  const last = lastUpkeepReview(root);
  assert.ok(last.state === "unreadable");
  assert.ok(last.problem.startsWith(`${file.replaceAll("\\", "/")} cannot be read: `), last.problem);
  assert.match(last.problem, /\. Take it away: the next review writes it anew$/);
});

test("the line of the start context is there from the day that the review is as old as the profile's days", () => {
  const made = { state: "made", date: "2026-12-01", commit: ONE } as const;
  assert.deepEqual(upkeepDueLine(made, 30, "2026-12-01"), []);
  assert.deepEqual(upkeepDueLine(made, 30, "2026-12-30"), []);
  assert.deepEqual(upkeepDueLine(made, 30, "2026-12-31"), [
    "Upkeep due (30 days old). Tell the person: `/honsha:upkeep` starts it.",
  ]);
  assert.deepEqual(upkeepDueLine(made, 1, "2026-12-02"), [
    "Upkeep due (1 day old). Tell the person: `/honsha:upkeep` starts it.",
  ]);
  // One dated after today is the doctor's to say.
  assert.deepEqual(upkeepDueLine(made, 30, "2026-11-30"), []);
  assert.deepEqual(upkeepDueLine({ state: "never" }, 30, "2026-12-01"), [
    "Upkeep due (never made). Tell the person: `/honsha:upkeep` starts it.",
  ]);
  assert.deepEqual(upkeepDueLine({ state: "unreadable", problem: "x" }, 30, "2026-12-01"), [
    "Upkeep due (record unreadable). Tell the person: `/honsha:upkeep` starts it.",
  ]);
});
