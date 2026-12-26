import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { GITLEAKS } from "../modules/security/tools.ts";
import { mustGit, tryGit } from "./git.ts";
import { spawnSync } from "./programs.ts";
import { commitFile, copyOf, isolateGit, joinedProject, skippedWithout, temporaryRepository } from "./testing.ts";
import { test } from "node:test";

isolateGit();

test("the copy of a repository is another folder, on the same commit and clean, and a commit in it leaves the first as it was", () => {
  const first = temporaryRepository();
  commitFile(first, "a.txt", "a\n");
  const head = mustGit(first, "rev-parse", "HEAD");
  const copy = copyOf(first);
  assert.notEqual(copy, first);
  assert.equal(mustGit(copy, "rev-parse", "HEAD"), head);
  assert.equal(mustGit(copy, "status", "--porcelain"), "");
  commitFile(copy, "b.txt", "b\n");
  assert.equal(mustGit(first, "rev-parse", "HEAD"), head);
  assert.ok(!existsSync(join(first, "b.txt")));
  assert.equal(mustGit(first, "status", "--porcelain"), "");
});

test("a commit in a repository of the tests starts no maintenance of git's, which would go on in the background", () => {
  const repository = temporaryRepository();
  const traced = spawnSync("git", ["commit", "--allow-empty", "--message", "chore: change nothing"], {
    cwd: repository,
    encoding: "utf8",
    env: { ...process.env, GIT_TRACE: "1" },
  });
  assert.equal(traced.status, 0, traced.stderr);
  // The trace is there, and names no other git that the commit started: `maintenance`, or `gc` where git is older.
  assert.match(traced.stderr, /git commit --allow-empty/);
  assert.doesNotMatch(traced.stderr, /git (maintenance|gc)\b/);
});

test("two repositories of the tests, empty or joined, are two folders, each with its own commits and configuration", () => {
  for (const make of [temporaryRepository, joinedProject]) {
    const one = make();
    const other = make();
    assert.notEqual(one, other);
    const before = mustGit(other, "log", "--format=%H", "--all");
    commitFile(one, "a.txt", "a\n");
    mustGit(one, "config", "honsha.test", "one");
    assert.equal(mustGit(other, "log", "--format=%H", "--all"), before);
    assert.equal(tryGit(other, "config", "honsha.test").ok, false);
    assert.ok(!existsSync(join(other, "a.txt")));
  }
});

test("a tool's skip asks for its version at its first read alone, and says that it is not installed where none comes", () => {
  let asked = 0;
  const missing = skippedWithout(GITLEAKS, () => {
    asked += 1;
    return null;
  });
  assert.equal(asked, 0);
  assert.equal(missing.skip, "gitleaks is not installed");
  assert.equal(missing.skip, "gitleaks is not installed");
  assert.equal(asked, 1);
  // A tool that started and printed nothing is there.
  assert.equal(skippedWithout(GITLEAKS, () => "").skip, false);
});
