import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import {
  changedFiles,
  changedLineCount,
  currentBranch,
  defaultBranch,
  diffText,
  isClean,
  isRepo,
  mergeBase,
  stampKey,
} from "../../src/lib/git.ts";
import { MAX_INTENT_CHARS, readStamp, readWorkItem, stampIsCurrent, stateDir, writeStamp, writeWorkItem, type WorkItem } from "../../src/lib/state.ts";
import { makeRepo, makeTempDir } from "../helpers/repo.ts";

test("branch queries", (t) => {
  const repo = makeRepo(t);
  assert.equal(isRepo(repo.dir), true);
  assert.equal(isRepo(makeTempDir(t)), false);
  assert.equal(defaultBranch(repo.dir), "main");
  repo.git("switch", "--quiet", "--create", "item-1");
  assert.equal(currentBranch(repo.dir), "item-1");
});

test("changed files, diff and stat cover the committed range; working tree on request", (t) => {
  const repo = makeRepo(t, { "a.ts": "one\n", "old.ts": "x\n" });
  repo.git("switch", "--quiet", "--create", "item-1");
  repo.git("mv", "old.ts", "new.ts");
  repo.commit({ "a.ts": "one\ntwo\n", ".github/ci.yml": "on: push\n" });
  repo.write({ "untracked.ts": "u\n" });

  const base = mergeBase(repo.dir);
  const committed = changedFiles(repo.dir, base);
  assert.deepEqual(
    committed.map((file) => `${file.status} ${file.path}${file.oldPath === undefined ? "" : ` <- ${file.oldPath}`}`).toSorted(),
    ["A .github/ci.yml", "M a.ts", "R new.ts <- old.ts"],
  );
  assert.ok(changedFiles(repo.dir, base, { workingTree: true }).some((file) => file.status === "?" && file.path === "untracked.ts"));
  assert.match(diffText(repo.dir, base), /\+two/);
  assert.equal(changedLineCount(repo.dir, base), 2, "two added lines; the rename adds none");
});

test("a stamp key needs a clean tree and changes with the content", (t) => {
  const repo = makeRepo(t);
  repo.git("switch", "--quiet", "--create", "item-1");
  repo.commit({ "a.ts": "1\n" });
  const first = stampKey(repo.dir);
  assert.equal(stampKey(repo.dir), first);

  repo.write({ "a.ts": "2\n" });
  assert.equal(isClean(repo.dir), false);
  assert.throws(() => stampKey(repo.dir), /uncommitted/);

  repo.commit({});
  assert.notEqual(stampKey(repo.dir), first);
});

test("the state folder is created on request only", (t) => {
  const repo = makeRepo(t);
  const dir = stateDir(repo.dir, { create: false });
  assert.equal(existsSync(dir), false, "a hook in a repository Honsha does not manage leaves no folder");
  assert.equal(stateDir(repo.dir), dir);
  assert.equal(existsSync(dir), true);
});

test("work item and stamps are stored per worktree and checked against the content", (t) => {
  const repo = makeRepo(t);
  repo.git("switch", "--quiet", "--create", "item-1");
  repo.commit({ "a.ts": "1\n" });

  assert.equal(readWorkItem(repo.dir), undefined);
  const item: WorkItem = {
    repo: "org/kit",
    number: 7,
    title: "Add a thing",
    url: "https://github.com/org/kit/issues/7",
    author: "owner-a",
    approval: "wrote",
    intent: "Users can do the thing.",
    branch: "item-1",
    startedAt: "2026-12-02T10:00:00Z",
  };
  writeWorkItem(repo.dir, item);
  assert.deepEqual(readWorkItem(repo.dir), item);

  assert.equal(stampIsCurrent(repo.dir, "verify"), false);
  writeStamp(repo.dir, { kind: "verify", key: stampKey(repo.dir), at: "2026-12-02T10:05:00Z", ok: true });
  assert.equal(readStamp(repo.dir, "verify")?.ok, true);
  assert.equal(stampIsCurrent(repo.dir, "verify"), true);

  repo.commit({ "a.ts": "2\n" });
  assert.equal(stampIsCurrent(repo.dir, "verify"), false);
  assert.equal(isClean(repo.dir), true, "state files must not appear in the working tree");
});

test("a work item whose intent is longer than start keeps is refused where it is read", (t) => {
  const repo = makeRepo(t);
  const item: WorkItem = {
    repo: "org/kit",
    number: 7,
    title: "Add a thing",
    url: "https://github.com/org/kit/issues/7",
    author: "owner-a",
    approval: "thumbs-up",
    intent: "😀".repeat(MAX_INTENT_CHARS / 2),
    branch: "item-1",
    startedAt: "2026-12-02T10:00:00Z",
  };
  writeWorkItem(repo.dir, item);
  assert.deepEqual(readWorkItem(repo.dir), item, "the longest intent start writes");
  writeWorkItem(repo.dir, { ...item, intent: `${item.intent}x` });
  assert.throws(() => readWorkItem(repo.dir), /^Error: malformed work item in .*item\.json$/);
});
