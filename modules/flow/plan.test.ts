import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { mustGit } from "../../base/git.ts";
import { commitFile, isolateGit, joinedProject } from "../../base/testing.ts";
import { workPlan } from "./plan.ts";
import { fillWork } from "./testing.ts";
import { meeting, writesOf } from "./work-file.ts";
import { capture, hosted, open } from "./work-testing.ts";

isolateGit();

const plan = (repository: string): string => capture((log) => workPlan(repository, log));

/** Says in the plan of a work what it writes, and leaves the approval to the person where `approved` is false. */
function writes(repository: string, name: string, paths: string, approved = true): void {
  const file = join(repository, "docs", "work", `${name}.md`);
  const text = readFileSync(file, "utf8").replace(/^Writes: .*$/m, `Writes: ${paths}`);
  writeFileSync(
    file,
    approved ? text : text.replace(/^Approved: .*$/m, "Approved: <what the person decided, with its day>"),
  );
}

const said = (paths: string): string[] => writesOf(`# 0001 A\n\n## Plan\n\nA step.\n\nWrites: ${paths}\n`);

test("the paths of a plan are read off its lines, however each is written", () => {
  assert.deepEqual(said("`src/login.ts`, ./src/auth/, docs"), ["src/login.ts", "src/auth", "docs"]);
  assert.deepEqual(said("<the paths that the work writes, with commas between>"), []);
  assert.deepEqual(said("src/long/path.ts, docs/,\n  `src/auth/`\n\nMore words, and more."), [
    "src/long/path.ts",
    "docs",
    "src/auth",
  ]);
  assert.deepEqual(said("\n- src/a.ts\n- src/b.ts\nApproved: yes"), ["src/a.ts", "src/b.ts"]);
  assert.deepEqual(said("src/a.ts\n1. Do a.\n2. Do b.\nApproved: yes"), ["src/a.ts"]);
  assert.deepEqual(said("src/a.ts\n- Do a, then b.\nApproved: yes"), ["src/a.ts"]);
  assert.deepEqual(writesOf("# 0001 A\n\n## Scope\n\nWrites: src\n"), []);
});

test("two works meet on a path that both write, and in a folder that one writes", () => {
  assert.deepEqual(meeting(["src/a.ts", "docs"], ["src/a.ts"]), ["src/a.ts"]);
  assert.deepEqual(meeting(["src/auth/login.ts"], ["src/auth"]), ["src/auth/login.ts"]);
  // What is said is a path of this work: the words of another branch are not carried here.
  assert.deepEqual(meeting(["src/auth"], ["src/auth/login.ts"]), ["src/auth"]);
  assert.deepEqual(meeting(["src/auth"], ["src/author.ts", "src/authn"]), []);
});

test("a plan is ready for the person once it lacks their yes alone", () => {
  const repository = joinedProject();
  open(repository, "add-login", "standard");
  const shown = capture((log) => assert.throws(() => workPlan(repository, log), /not ready for the person/));
  assert.match(shown, /"Plan" does not name the paths that the work writes, after "Writes:"/);
  assert.match(shown, /"Intent" is not filled in/);
  assert.doesNotMatch(shown, /is not approved/);
  fillWork(repository, "0001-add-login");
  writes(repository, "0001-add-login", "src/login.ts", false);
  assert.match(plan(repository), /^ok {7}no other open work writes[\s\S]*stop for their yes\.$/);
});

test("the plan names each open work that writes the same paths, wherever its file is, and no merged one", () => {
  const { repository } = hosted();
  // One whose plan is committed on its branch.
  open(repository, "first", "standard");
  fillWork(repository, "0001-first");
  writes(repository, "0001-first", "src/auth/, docs/a.md");
  mustGit(repository, "commit", "--quiet", "--all", "--message", "docs: the plan");
  mustGit(repository, "switch", "--quiet", "main");
  // One in a worktree, whose plan waits for its yes and is not committed.
  open(repository, "second", "standard");
  mustGit(repository, "add", "--all");
  mustGit(repository, "commit", "--quiet", "--message", "docs: open");
  mustGit(repository, "switch", "--quiet", "main");
  const tree = join(repository, "..", `${repository.split(/[\\/]/).at(-1)}-tree`);
  mustGit(repository, "worktree", "add", "--quiet", tree, "work/0002-second");
  writes(tree, "0002-second", "src/pay.ts");
  // One that the default branch holds already.
  open(repository, "third", "standard");
  fillWork(repository, "0003-third");
  writes(repository, "0003-third", "src/");
  mustGit(repository, "commit", "--quiet", "--all", "--message", "docs: the plan");
  mustGit(repository, "switch", "--quiet", "main");
  mustGit(repository, "merge", "--quiet", "--squash", "work/0003-third");
  mustGit(repository, "commit", "--quiet", "--message", "feat: third");
  commitFile(repository, "later.txt", "one\n");

  open(repository, "fourth", "standard");
  fillWork(repository, "0004-fourth");
  writes(repository, "0004-fourth", "src/auth/login.ts, src/pay.ts, README.md");
  const shown = plan(repository);
  assert.match(shown, /^warning {2}0001-first, .*: src\/auth\/login\.ts$/m);
  assert.match(shown, /^warning {2}0002-second, .*: src\/pay\.ts$/m);
  assert.doesNotMatch(shown, /0003-third|^ok/m);
  assert.match(shown, /propose which of the works comes first/);
  assert.ok(existsSync(tree));
  mustGit(repository, "worktree", "remove", "--force", tree);
});

test("the quick lane has no plan to read", () => {
  const repository = joinedProject();
  open(repository, "fix-typo");
  assert.equal(plan(repository), "The quick lane has no plan.");
});

test("a work whose branch holds no commit yet is met, and one that names no path is said to be unknown", () => {
  const { repository } = hosted();
  const tree = join(repository, "..", `${repository.split(/[\\/]/).at(-1)}-tree`);
  mustGit(repository, "worktree", "add", "--quiet", "--detach", tree);
  open(tree, "first", "standard");
  writes(tree, "0001-first", "src/auth/", false);
  open(repository, "second", "standard");
  fillWork(repository, "0002-second");
  writes(repository, "0002-second", "src/auth/login.ts");
  assert.match(plan(repository), /^warning {2}0001-first, .*: src\/auth\/login\.ts$/m);
  writes(tree, "0001-first", "", false);
  const shown = plan(repository);
  assert.match(shown, /^unknown {2}0001-first, .* does not say which paths it writes$/m);
  assert.doesNotMatch(shown, /^ok/m);
  mustGit(repository, "worktree", "remove", "--force", tree);
});
