import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { baseOf } from "../../base/change.ts";
import { mustGit, tryGit } from "../../base/git.ts";
import {
  commitFile,
  isolateGit,
  joinedProject,
  shareLessons,
  shareNothing,
  temporaryFolder,
  temporaryRepository,
} from "../../base/testing.ts";
import { addLesson, parseTopic } from "../lessons/lessons.ts";
import { closeOnYes, fillWork } from "./testing.ts";
import { workUpdate } from "./update.ts";
import { hosted, landOnHost, open, told, NOW, PASSES } from "./work-testing.ts";
import { test } from "node:test";

isolateGit();

/** A topic's file of lessons, of these symptoms in this order. */
const topicOf = (...symptoms: string[]): string =>
  symptoms.reduce<string | null>((text, symptom) => addLesson(text, "git", told(symptom)), null) ?? "";

/**
 * A project with a host whose default branch holds a topic of lessons, in this folder, of these symptoms, and a work
 * opened on it that added one more lesson to that topic, all committed.
 */
function workWithLesson(
  lane: string,
  folder = "docs/lessons",
  symptoms = ["one"],
): { repository: string; host: string; file: string } {
  const { repository, host } = hosted();
  const file = `${folder}/git.md`;
  commitFile(repository, file, topicOf(...symptoms));
  mustGit(repository, "push", "--quiet", "origin", "main");
  open(repository, "add-login", lane);
  writeFileSync(join(repository, file), topicOf(...symptoms, "the work's"));
  fillWork(repository, "0001-add-login");
  return { repository, host, file };
}

/** What `honsha work update` printed, and the message of the error that it ended with, or none. */
function updating(repository: string): { shown: string; error: string } {
  const lines: string[] = [];
  try {
    workUpdate(repository, (line) => lines.push(line));
    return { shown: lines.join("\n"), error: "" };
  } catch (error) {
    return { shown: lines.join("\n"), error: error instanceof Error ? error.message : String(error) };
  }
}

const unmerged = (repository: string): string => mustGit(repository, "diff", "--name-only", "--diff-filter=U");

const symptomsIn = (repository: string, file: string): string[] =>
  parseTopic(readFileSync(join(repository, file), "utf8")).map((lesson) => lesson.symptom);

test("bringing the default branch in makes a merge commit over the work's own, moves its base and pushes nothing", () => {
  const { repository, host } = hosted();
  open(repository, "add-login", "standard");
  fillWork(repository, "0001-add-login");
  const before = mustGit(repository, "rev-parse", "HEAD");
  landOnHost(host, { "merged.txt": "one\n" });

  const { shown, error } = updating(repository);
  assert.equal(error, "");
  // A merge, never a rebase: the work's commits keep their hashes.
  assert.equal(mustGit(repository, "rev-parse", "HEAD^1"), before);
  assert.equal(mustGit(repository, "rev-parse", "HEAD^2"), mustGit(repository, "rev-parse", "origin/main"));
  assert.equal(
    mustGit(repository, "log", "-1", "--format=%s"),
    "Merge remote-tracking branch 'origin/main' into work/0001-add-login",
  );
  assert.ok(existsSync(join(repository, "merged.txt")));
  assert.equal(mustGit(repository, "status", "--porcelain"), "");
  assert.equal(baseOf(repository, "main").commit, mustGit(repository, "rev-parse", "origin/main"));
  assert.match(shown, /^merged {3}origin\/main into work\/0001-add-login: 1 commit brought in$/m);
  assert.match(shown, /the work's base moved.*`honsha work check` runs again/s);
  assert.ok(!tryGit(host, "rev-parse", "--verify", "--quiet", "refs/heads/work/0001-add-login").ok);

  // Once it holds what the host has, there is nothing to bring in.
  const merged = mustGit(repository, "rev-parse", "HEAD");
  assert.match(updating(repository).shown, /^nothing to bring in: work\/0001-add-login holds origin\/main already$/m);
  assert.equal(mustGit(repository, "rev-parse", "HEAD"), merged);
});

test("bringing the default branch in mends the lessons that two works added to one topic, and commits the merge", () => {
  const { repository, host, file } = workWithLesson("standard");
  landOnHost(host, { [file]: topicOf("one", "brought in"), "merged.txt": "one\n" });

  const { shown, error } = updating(repository);
  assert.equal(error, "");
  assert.deepEqual(symptomsIn(repository, file), ["one", "brought in", "the work's"]);
  assert.match(shown, /^mended {3}docs\/lessons\/git\.md: the lessons of both sides$/m);
  assert.match(shown, /^merged {3}origin\/main into work\/0001-add-login: 2 commits brought in$/m);
  // Git's lines of the conflicts are no part of the message.
  assert.equal(
    mustGit(repository, "log", "-1", "--format=%B"),
    "Merge remote-tracking branch 'origin/main' into work/0001-add-login",
  );
  assert.equal(mustGit(repository, "rev-parse", "HEAD^2"), mustGit(repository, "rev-parse", "origin/main"));
  assert.equal(mustGit(repository, "status", "--porcelain"), "");
});

test("in the repository that holds a shared folder its lessons are mended too, and a work of the quick lane is told to check again", () => {
  const { repository, host, file } = workWithLesson("quick", "lessons");
  landOnHost(host, { [file]: topicOf("one", "brought in") });

  // Where the machine does not share it, a folder named lessons is no store of lessons.
  const elsewhere = updating(repository);
  assert.match(elsewhere.shown, /^conflict lessons\/git\.md$/m);
  assert.match(elsewhere.error, /stops at 1 conflict/);
  mustGit(repository, "merge", "--abort");

  shareLessons(join(repository, "lessons"));
  try {
    const { shown, error } = updating(repository);
    assert.equal(error, "");
    assert.deepEqual(symptomsIn(repository, file), ["one", "brought in", "the work's"]);
    assert.match(shown, /^mended {3}lessons\/git\.md: the lessons of both sides$/m);
    assert.match(shown, /the work's base moved.*`honsha work check` runs again/s);
    assert.doesNotMatch(shown, /honsha review/);
  } finally {
    shareNothing();
  }
});

test("at any other conflict the merge stops in progress, with the lessons mended and every other file named", () => {
  const { repository, host, file } = workWithLesson("standard");
  commitFile(repository, "README.md", "the work's\n");
  landOnHost(host, { [file]: topicOf("one", "brought in"), "README.md": "brought in\n" });

  const { shown, error } = updating(repository);
  assert.match(shown, /^mended {3}docs\/lessons\/git\.md: the lessons of both sides$/m);
  assert.match(shown, /^conflict README\.md$/m);
  assert.match(
    error,
    /^the merge of origin\/main stops at 1 conflict: resolve each file named above so that it holds what both sides mean, `git add` it, then `git commit --no-edit --cleanup=strip`; or go back with `git merge --abort`\. Then `honsha work check` runs again, and says what else the change needs$/,
  );
  assert.equal(unmerged(repository), "README.md");
  assert.ok(tryGit(repository, "rev-parse", "--verify", "--quiet", "MERGE_HEAD").ok);
  assert.deepEqual(symptomsIn(repository, file), ["one", "brought in", "the work's"]);

  // While the merge is in progress, the command changes nothing.
  assert.match(
    updating(repository).error,
    /^a merge is in progress: resolve each of its files, `git add` it, then `git commit --no-edit --cleanup=strip`/,
  );
});

test("a mended topic over the limit of lessons holds the lessons of both and stays a conflict, with the reason", () => {
  const nine = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];
  const { repository, host, file } = workWithLesson("standard", "docs/lessons", nine);
  landOnHost(host, { [file]: topicOf(...nine, "brought in") });

  const { shown, error } = updating(repository);
  assert.match(
    shown,
    /^conflict docs\/lessons\/git\.md: it would hold 11 lessons, and 10 is the most: show the person the topic/m,
  );
  assert.match(error, /stops at 1 conflict/);
  assert.equal(unmerged(repository), file);
  assert.deepEqual(symptomsIn(repository, file), [...nine, "brought in", "the work's"]);
});

test("bringing the default branch in changes nothing on a closed work, over changes not committed, or where origin does not answer", () => {
  const closed = joinedProject();
  open(closed, "add-login");
  fillWork(closed, "0001-add-login");
  closeOnYes(closed, NOW, () => {});
  assert.match(
    updating(closed).error,
    /^docs\/work\/0001-add-login\.md is closed: `honsha work reopen` comes first, and its change to the work's file is committed before this$/,
  );

  const { repository, host } = hosted();
  open(repository, "add-login", "standard");
  fillWork(repository, "0001-add-login");
  landOnHost(host, { "merged.txt": "one\n" });
  const before = mustGit(repository, "rev-parse", "HEAD");
  writeFileSync(join(repository, "loose.txt"), "one\n");
  assert.match(
    updating(repository).error,
    /^there are changes that are not committed, .*: commit them first\n\?\? loose\.txt$/,
  );
  rmSync(join(repository, "loose.txt"));

  mustGit(repository, "remote", "set-url", "origin", join(temporaryFolder(), "gone"));
  // What git said is not shown: it may hold the address of origin, credentials and all.
  assert.equal(
    updating(repository).error,
    "origin did not answer, so nothing was brought in: run this again once it does",
  );
  assert.equal(mustGit(repository, "rev-parse", "HEAD"), before);
  assert.ok(!existsSync(join(repository, "merged.txt")));
});

test("where the profile names no host, the local default branch is brought in, and nothing is fetched", () => {
  const repository = joinedProject();
  open(repository, "add-login", "standard");
  fillWork(repository, "0001-add-login");
  const tree = join(temporaryFolder(), "main");
  mustGit(repository, "worktree", "add", "--quiet", tree, "main");
  commitFile(tree, "merged.txt", "one\n");

  const { shown, error } = updating(repository);
  assert.equal(error, "");
  assert.match(shown, /^merged {3}main into work\/0001-add-login: 1 commit brought in$/m);
  assert.equal(mustGit(repository, "log", "-1", "--format=%s"), "Merge branch 'main' into work/0001-add-login");
  assert.equal(mustGit(repository, "rev-parse", "HEAD^2"), mustGit(repository, "rev-parse", "main"));
});

test("where a hook of the repository refuses the merge's commit, the merge stays in progress and git's words are shown", () => {
  const { repository, host, file } = workWithLesson("standard");
  landOnHost(host, { "merged.txt": "one\n" });
  const hook = join(repository, ".git", "hooks", "commit-msg");
  writeFileSync(hook, "#!/bin/sh\necho 'refused by the hook' >&2\nexit 1\n", { mode: 0o755 });

  const plain = updating(repository).error;
  assert.match(plain, /^git did not make the merge, which is in progress: go back with `git merge --abort`\n/);
  assert.match(plain, /refused by the hook/);
  mustGit(repository, "merge", "--abort");

  // Where the lessons were mended first, they are said to be.
  mustGit(repository, "reset", "--quiet", "--hard", "HEAD");
  landOnHost(host, { [file]: topicOf("one", "brought in") });
  const mended = updating(repository);
  assert.match(mended.shown, /^mended {3}docs\/lessons\/git\.md: the lessons of both sides$/m);
  assert.match(
    mended.error,
    /^the conflicts are mended, and git did not commit the merge, which is in progress: go back with `git merge --abort`\n/,
  );
  assert.match(mended.error, /refused by the hook/);
});

test("where the default branch is not a branch here, nothing is brought in", () => {
  const repository = joinedProject();
  open(repository, "add-login", "standard");
  fillWork(repository, "0001-add-login");
  mustGit(repository, "branch", "--quiet", "-D", "main");
  assert.match(updating(repository).error, /^main is not a branch here, so nothing was brought in$/);
});

test("in a project whose root is a folder of the repository, its lessons are mended and a file outside it is named", () => {
  const repository = temporaryRepository();
  commitFile(repository, "app/honsha.json", `${JSON.stringify({ verify: [PASSES] })}\n`);
  const outside = "docs/lessons/git.md";
  const inside = `app/${outside}`;
  for (const file of [inside, outside]) commitFile(repository, file, topicOf("one"));
  const app = join(repository, "app");
  open(app, "add-login", "standard");
  for (const file of [inside, outside]) writeFileSync(join(repository, file), topicOf("one", "the work's"));
  fillWork(app, "0001-add-login");
  const tree = join(temporaryFolder(), "main");
  mustGit(repository, "worktree", "add", "--quiet", tree, "main");
  for (const file of [inside, outside]) writeFileSync(join(tree, file), topicOf("one", "brought in"));
  mustGit(tree, "commit", "--quiet", "--all", "--message", "docs(lessons): add one");

  const { shown, error } = updating(app);
  assert.match(shown, /^mended {3}app\/docs\/lessons\/git\.md: the lessons of both sides$/m);
  assert.match(shown, /^conflict docs\/lessons\/git\.md$/m);
  assert.match(error, /stops at 1 conflict/);
  assert.deepEqual(symptomsIn(app, outside), ["one", "brought in", "the work's"]);
  assert.equal(unmerged(repository), outside);
});

test("a topic's file that a side made a link is not mended, and nothing is written through it", () => {
  const repository = joinedProject();
  // Links are kept as plain files that hold their target, so that the test runs alike where links cannot be made.
  mustGit(repository, "config", "core.symlinks", "false");
  const file = "docs/lessons/git.md";
  commitFile(repository, file, topicOf("one"));
  /** Makes the file a link, whose target is a topic's text, in the folder's index, and commits it. */
  const link = (folder: string, symptoms: string[]): void => {
    const target = join(temporaryFolder(), "target");
    writeFileSync(target, topicOf(...symptoms));
    const blob = mustGit(folder, "hash-object", "-w", target);
    mustGit(folder, "update-index", "--cacheinfo", `120000,${blob},${file}`);
    mustGit(folder, "checkout", "--", file);
    mustGit(folder, "commit", "--quiet", "--all", "--message", "docs(lessons): link the topic");
  };
  open(repository, "add-login", "standard");
  fillWork(repository, "0001-add-login");
  link(repository, ["one", "the work's"]);
  const tree = join(temporaryFolder(), "main");
  mustGit(repository, "worktree", "add", "--quiet", tree, "main");
  link(tree, ["one", "brought in"]);

  const { shown, error } = updating(repository);
  assert.doesNotMatch(shown, /mended/);
  assert.match(shown, /^conflict docs\/lessons\/git\.md$/m);
  assert.match(error, /stops at 1 conflict/);
  assert.equal(unmerged(repository), file);
});

test("a file in conflict whose name holds a control character is named as the plugin quotes a name", () => {
  const repository = joinedProject();
  const odd = "odd\u007fname.txt";
  commitFile(repository, odd, "one\n");
  open(repository, "add-login", "standard");
  fillWork(repository, "0001-add-login");
  commitFile(repository, odd, "the work's\n");
  const tree = join(temporaryFolder(), "main");
  mustGit(repository, "worktree", "add", "--quiet", tree, "main");
  commitFile(tree, odd, "brought in\n");

  const { shown } = updating(repository);
  assert.ok(shown.split("\n").includes('conflict "odd\\u007fname.txt"'), shown);
});
