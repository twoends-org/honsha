import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ensureHook } from "./git-hooks.ts";
import { commitFile, isolateGit, mustGit, temporaryFolder, temporaryRepository, tryGit } from "./testing.ts";

isolateGit();

/** A repository with the guard, one commit on `main`, and a remote that holds it. */
function guardedClone(): string {
  const remote = temporaryFolder();
  mustGit(remote, "init", "--bare", "--initial-branch", "main");
  const clone = temporaryRepository();
  mustGit(clone, "remote", "add", "origin", remote);
  assert.equal(ensureHook(clone, "pre-push"), "placed");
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

test("the branch that the remote names as its default is refused too, under a profile that names another", () => {
  const clone = guardedClone();
  mustGit(clone, "push", "origin", "main");
  mustGit(clone, "remote", "set-head", "origin", "main");
  writeFileSync(join(clone, "honsha.json"), '{\n  "defaultBranch": "trunk"\n}\n');
  commitFile(clone, "second.txt", "two\n");
  const push = tryGit(clone, "push", "origin", "main");
  assert.equal(push.ok, false);
  assert.match(push.output, /a push to main is refused/);
  assert.ok(tryGit(clone, "push", "origin", "main:work/0001-add-login").ok);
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
  assert.equal(ensureHook(repository, "pre-push"), "placed");
  assert.equal(ensureHook(repository, "pre-push"), "current");
  const file = join(repository, ".git", "hooks", "pre-push");
  writeFileSync(file, `${readFileSync(file, "utf8")}# an older text\n`);
  assert.equal(ensureHook(repository, "pre-push"), "updated");
  assert.equal(ensureHook(repository, "pre-push"), "current");
});

test("a hook that is not the plugin's is left as it is", () => {
  const repository = temporaryRepository();
  const file = join(repository, ".git", "hooks", "pre-push");
  mkdirSync(join(repository, ".git", "hooks"), { recursive: true });
  writeFileSync(file, "#!/bin/sh\nexit 0\n");
  assert.equal(ensureHook(repository, "pre-push"), "foreign");
  assert.equal(readFileSync(file, "utf8"), "#!/bin/sh\nexit 0\n");
});

test("a repository that keeps its hooks elsewhere is left as it is", () => {
  const repository = temporaryRepository();
  mustGit(repository, "config", "core.hooksPath", ".husky");
  assert.equal(ensureHook(repository, "pre-push"), "hooks-path");
});

test("a folder that is no repository is said to be none", () => {
  assert.equal(ensureHook(temporaryFolder(), "pre-push"), "not-a-repository");
});

/** A repository with the commit check and one commit. */
function checkedRepository(): string {
  const repository = temporaryRepository();
  assert.equal(ensureHook(repository, "commit-msg"), "placed");
  mustGit(repository, "commit", "--allow-empty", "--message", "chore: start");
  return repository;
}

function commit(repository: string, ...message: string[]): { ok: boolean; output: string } {
  return tryGit(repository, "commit", "--allow-empty", ...message.flatMap((part) => ["--message", part]));
}

test("a commit in the form of Conventional Commits passes", () => {
  const repository = checkedRepository();
  for (const subject of [
    "feat(login): add the form",
    "fix: read a profile that names no branch",
    "feat(api)!: drop the old route",
    "docs(work): close 0007-count-notes",
    "chore(deps): bump pnpm to 12.25.1",
    "fix: x",
  ]) {
    assert.ok(commit(repository, subject, "A body, With Anything in it.").ok, subject);
  }
});

test("a commit in another form is refused, with the form that is asked", () => {
  const repository = checkedRepository();
  for (const subject of [
    "add the form",
    "Feat: add the form",
    "feature: add the form",
    "feat(login) add the form",
    "feat(login):add the form",
    "feat(): add the form",
    "feat(login): Add the form",
    "feat(login): add the form.",
  ]) {
    const refused = commit(repository, subject);
    assert.equal(refused.ok, false, subject);
    assert.match(refused.output, /not in the form of Conventional Commits/);
    assert.ok(refused.output.includes(`  ${subject}\n`), subject);
  }
  assert.equal(mustGit(repository, "rev-list", "--count", "HEAD"), "1");
});

test("what git writes by itself passes: a merge, a revert, a fixup", () => {
  const repository = checkedRepository();
  mustGit(repository, "switch", "--create", "work");
  mustGit(repository, "commit", "--allow-empty", "--message", "feat: add a thing");
  mustGit(repository, "switch", "main");
  assert.ok(tryGit(repository, "merge", "--no-ff", "--no-edit", "work").ok);
  assert.match(mustGit(repository, "log", "-1", "--format=%s"), /^Merge branch 'work'/);
  commitFile(repository, "first.txt", "one\n");
  assert.ok(tryGit(repository, "revert", "--no-edit", "HEAD").ok);
  assert.ok(tryGit(repository, "commit", "--allow-empty", "--fixup", "HEAD").ok);
});

test("the commit check is placed beside the guard, each known by its own line", () => {
  const repository = temporaryRepository();
  assert.equal(ensureHook(repository, "pre-push"), "placed");
  assert.equal(ensureHook(repository, "commit-msg"), "placed");
  assert.equal(ensureHook(repository, "commit-msg"), "current");
  const file = join(repository, ".git", "hooks", "commit-msg");
  writeFileSync(file, readFileSync(join(repository, ".git", "hooks", "pre-push"), "utf8"));
  assert.equal(ensureHook(repository, "commit-msg"), "foreign");
});
