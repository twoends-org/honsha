import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ensurePrePush } from "./pre-push.ts";
import { commitFile, isolateGit, mustGit, temporaryFolder, temporaryRepository, tryGit } from "./testing.ts";

isolateGit();

/** A repository with the guard, one commit on `main`, and a remote that holds it. */
function guardedClone(): string {
  const remote = temporaryFolder();
  mustGit(remote, "init", "--bare", "--initial-branch", "main");
  const clone = temporaryRepository();
  mustGit(clone, "remote", "add", "origin", remote);
  assert.equal(ensurePrePush(clone), "placed");
  commitFile(clone, "first.txt", "one\n");
  return clone;
}

test("the first push of the default branch, which creates it, passes", () => {
  const clone = guardedClone();
  assert.ok(tryGit(clone, "push", "origin", "main").ok);
});

test("a later push to the default branch is refused", () => {
  const clone = guardedClone();
  mustGit(clone, "push", "origin", "main");
  commitFile(clone, "second.txt", "two\n");
  const push = tryGit(clone, "push", "origin", "main");
  assert.equal(push.ok, false);
  assert.match(push.output, /a push to main is refused/);
});

test("the default branch is the profile's", () => {
  const clone = guardedClone();
  writeFileSync(join(clone, "honsha.json"), '{\n  "defaultBranch": "trunk"\n}\n');
  mustGit(clone, "push", "origin", "main");
  mustGit(clone, "push", "origin", "main:trunk");
  commitFile(clone, "second.txt", "two\n");
  assert.ok(tryGit(clone, "push", "origin", "main").ok);
  assert.match(tryGit(clone, "push", "origin", "main:trunk").output, /a push to trunk is refused/);
});

test("a work branch is pushed, and pushed again", () => {
  const clone = guardedClone();
  mustGit(clone, "push", "origin", "main");
  mustGit(clone, "switch", "--create", "work");
  commitFile(clone, "second.txt", "two\n");
  assert.ok(tryGit(clone, "push", "origin", "work").ok);
  commitFile(clone, "third.txt", "three\n");
  assert.ok(tryGit(clone, "push", "origin", "work").ok);
});

test("a force push of a work branch is refused, and its deletion passes", () => {
  const clone = guardedClone();
  mustGit(clone, "switch", "--create", "work");
  commitFile(clone, "second.txt", "two\n");
  mustGit(clone, "push", "origin", "work");
  mustGit(clone, "commit", "--amend", "--message", "rewritten");
  const push = tryGit(clone, "push", "--force", "origin", "work");
  assert.equal(push.ok, false);
  assert.match(push.output, /not a fast-forward is refused/);
  assert.ok(tryGit(clone, "push", "origin", "--delete", "work").ok);
});

test("the guard is placed once, and rewritten when its text is old", () => {
  const repository = temporaryRepository();
  assert.equal(ensurePrePush(repository), "placed");
  assert.equal(ensurePrePush(repository), "current");
  const file = join(repository, ".git", "hooks", "pre-push");
  writeFileSync(file, `${readFileSync(file, "utf8")}# an older text\n`);
  assert.equal(ensurePrePush(repository), "updated");
  assert.equal(ensurePrePush(repository), "current");
});

test("a hook that is not the plugin's is left as it is", () => {
  const repository = temporaryRepository();
  const file = join(repository, ".git", "hooks", "pre-push");
  mkdirSync(join(repository, ".git", "hooks"), { recursive: true });
  writeFileSync(file, "#!/bin/sh\nexit 0\n");
  assert.equal(ensurePrePush(repository), "foreign");
  assert.equal(readFileSync(file, "utf8"), "#!/bin/sh\nexit 0\n");
});

test("a repository that keeps its hooks elsewhere is left as it is", () => {
  const repository = temporaryRepository();
  mustGit(repository, "config", "core.hooksPath", ".husky");
  assert.equal(ensurePrePush(repository), "hooks-path");
});

test("a folder that is no repository is said to be none", () => {
  assert.equal(ensurePrePush(temporaryFolder()), "not-a-repository");
});
