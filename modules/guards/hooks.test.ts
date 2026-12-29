import assert from "node:assert/strict";
import { rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { guardedClone, joinedRepository, ownHook, givenToOwnHooks } from "../../base/git-hooks-testing.ts";
import { ensureHook } from "../../base/git-hooks.ts";
import { mustGit, tryGit } from "../../base/git.ts";
import { spawnSync } from "../../base/programs.ts";
import { temporaryOrigin, commitFile, isolateGit, temporaryFolder, temporaryRepository } from "../../base/testing.ts";
import { test } from "node:test";

isolateGit();

test("the first push of the default branch, which creates it, passes", () => {
  const clone = guardedClone();
  assert.ok(tryGit(clone, "push", "origin", "main").ok);
});

test("the default branch is the profile's", () => {
  const clone = guardedClone();
  writeFileSync(join(clone, "honsha.json"), '{\n  "defaultBranch": "trunk"\n}\n');
  mustGit(clone, "push", "origin", "main");
  mustGit(clone, "push", "origin", "main:trunk");
  mustGit(clone, "remote", "set-head", "origin", "trunk");
  commitFile(clone, "second.txt", "two\n");
  assert.ok(tryGit(clone, "push", "origin", "main").ok);
  assert.match(tryGit(clone, "push", "origin", "main:trunk").output, /a push to `trunk` is refused/);
});

test("the branch that the remote names as its default is refused too, under a profile that names another", () => {
  const clone = guardedClone();
  mustGit(clone, "push", "origin", "main");
  mustGit(clone, "remote", "set-head", "origin", "main");
  writeFileSync(join(clone, "honsha.json"), '{\n  "defaultBranch": "trunk"\n}\n');
  commitFile(clone, "second.txt", "two\n");
  const push = tryGit(clone, "push", "origin", "main");
  assert.equal(push.ok, false);
  assert.match(push.output, /a push to `main` is refused/);
  assert.ok(tryGit(clone, "push", "origin", "main:work/0001-add-login").ok);
});

const profile = (defaultBranch: string) => `{\n  "defaultBranch": "${defaultBranch}"\n}\n`;

test("a change to the profile that names another branch does not open the one that is merged into", () => {
  const clone = guardedClone();
  const pushed = (branch: string): string => tryGit(clone, "push", "origin", `HEAD:${branch}`).output;
  mustGit(clone, "push", "origin", "main", "main:develop");
  // The clone does not know yet which branch of origin is its own: a usual name stands for it.
  commitFile(clone, "honsha.json", profile("work/0001-mine"));
  assert.match(pushed("main"), /a push to `main` is refused/);
  mustGit(clone, "remote", "set-head", "origin", "main");
  mustGit(clone, "config", "honsha.defaultBranch", "develop");
  assert.match(pushed("develop"), /a push to `develop` is refused/);
  mustGit(clone, "config", "--unset", "honsha.defaultBranch");
  // Merged, the profile that names it holds each later change to it.
  mustGit(clone, "switch", "--quiet", "--create", "merged", "HEAD~1");
  commitFile(clone, "honsha.json", profile("develop"));
  mustGit(clone, "update-ref", "refs/remotes/origin/main", "HEAD");
  mustGit(clone, "switch", "--quiet", "main");
  assert.match(pushed("develop"), /a push to `develop` is refused/);
  assert.match(pushed("work/0001-mine"), /new branch/);
});

test("in a clone of one branch alone, which knows no other of origin's, the usual names are not open", () => {
  const whole = guardedClone();
  mustGit(whole, "push", "origin", "main", "main:mine");
  const clone = join(temporaryFolder(), "one");
  const origin = mustGit(whole, "remote", "get-url", "origin");
  mustGit(whole, "clone", "--quiet", "--branch", "mine", "--single-branch", origin, clone);
  ensureHook(clone, "pre-push");
  commitFile(clone, "honsha.json", profile("work/0001-mine"));
  assert.match(tryGit(clone, "push", "origin", "HEAD:main").output, /a push to `main` is refused/);
});

test("the first line of a commit that is refused is shown with nothing that moves a terminal or turns the text around", () => {
  const repository = joinedRepository();
  assert.equal(ensureHook(repository, "commit-msg"), "placed");
  const line = "Citt\u00e0\u001b[2K\u007f\u0085\u009b\u202a\u202e\u2066\u2069\tone\u200d\u2699\ufe0f";
  const refused = tryGit(repository, "commit", "--allow-empty", "--message", line);
  assert.equal(refused.ok, false);
  assert.ok(refused.output.includes("\n  Citt\u00e0?[2K???????\tone\u200d\u2699\ufe0f\n"), refused.output);
});

test("on a first line that is not UTF-8 from end to end each byte outside ASCII is shown as a sign of its own", () => {
  const repository = joinedRepository();
  assert.equal(ensureHook(repository, "commit-msg"), "placed");
  const shown = (line: Buffer): string | undefined => {
    const message = join(temporaryFolder(), "message");
    writeFileSync(message, Buffer.concat([Buffer.from("Citt\u00e0 "), line, Buffer.from("\n")]));
    const hook = join(repository, ".git", "hooks", "commit-msg");
    const { status, stderr } = spawnSync("sh", [hook, message], { cwd: repository, encoding: "utf8" });
    assert.equal(status, 1);
    return stderr.split("\n")[1];
  };
  // The first and the last sign of each length in UTF-8, and those beside the halves of a pair, which are none.
  for (const sign of ["\u00a0", "\u07ff", "\u0800", "\ud7ff", "\ue000", "\uffff", "\u{10000}", "\u{10ffff}"])
    assert.equal(shown(Buffer.from(sign)), `  Citt\u00e0 ${sign}`);
  // A byte alone, a sign cut short, one written longer than it is, half of a pair, and one past the last.
  for (const bytes of [[0x9b], [0xc3], [0xe2, 0x82], [0xc1, 0x9b], [0xe0, 0x82, 0x9b], [0xf0, 0x80, 0x82, 0x9b]])
    assert.equal(shown(Buffer.from(bytes)), `  Citt?? ${"?".repeat(bytes.length)}`);
  for (const bytes of [
    [0xed, 0xa0, 0x80],
    [0xf4, 0x90, 0x80, 0x80],
    [0xf5, 0x80, 0x80, 0x80],
  ])
    assert.equal(shown(Buffer.from(bytes)), `  Citt?? ${"?".repeat(bytes.length)}`);
});

test("a first line that is not UTF-8 is refused also where `sed` and `tr` stop at such a byte but in the locale C", () => {
  const repository = joinedRepository();
  assert.equal(ensureHook(repository, "commit-msg"), "placed");
  // As those of macOS do. For a hook git puts its own programs first, so `sh` starts it here.
  const programs = temporaryFolder();
  for (const name of ["sed", "tr"]) {
    const stopping = `#!/bin/sh\n[ "$LC_ALL" = C ] || { echo "${name}: illegal byte sequence" >&2; exit 1; }\nPATH="$REAL" exec ${name} "$@"\n`;
    writeFileSync(join(programs, name), stopping, { mode: 0o755 });
  }
  const message = join(temporaryFolder(), "message");
  writeFileSync(message, Buffer.concat([Buffer.from("Citt"), Buffer.from([0xe0]), Buffer.from("\n")]));
  const hook = join(repository, ".git", "hooks", "commit-msg");
  const start = 'export REAL="$PATH"; PATH="$(cd "$1" && pwd):$PATH" exec sh "$2" "$3"';
  const env = { ...process.env, LC_ALL: "en_US.UTF-8" };
  const args = ["-c", start, "sh", programs, hook, message];
  const { status, stderr } = spawnSync("sh", args, { cwd: repository, encoding: "utf8", env });
  assert.equal(status, 1, stderr);
  assert.match(stderr, /^ {2}Citt\?$/m);
});

test("a branch called by a sentence is shown as a name, short and on one line", () => {
  const clone = guardedClone();
  const name = `work/0001-a\u00a0\`now\`-${"x".repeat(80)}`;
  mustGit(clone, "push", "origin", `main:${name}`);
  mustGit(clone, "commit", "--quiet", "--amend", "--allow-empty", "--message", "chore: another");
  const { output } = tryGit(clone, "push", "--force", "origin", `main:${name}`);
  assert.match(output, /a push to `work\/0001-a\?\??\?now\?-x{1,45}` that is not a fast-forward is refused/);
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

test("where the repository holds no profile the three hooks refuse nothing, and its own hooks still run", () => {
  const remote = temporaryOrigin();
  // As the default branch is before the work that joins is merged, and as a repository is after it left.
  const repository = temporaryRepository();
  mustGit(repository, "remote", "add", "origin", remote);
  for (const name of ["pre-push", "commit-msg", "pre-commit"] as const) {
    ownHook(repository, name);
    assert.equal(ensureHook(repository, name, "integrate"), "integrated");
  }
  writeFileSync(join(repository, ".gitignore"), "ran.txt\n");
  mustGit(repository, "add", ".gitignore");
  assert.ok(tryGit(repository, "commit", "--message", "Add the list").ok);
  mustGit(repository, "push", "origin", "main");
  commitFile(repository, "second.txt", "two\n");
  const push = tryGit(repository, "push", "origin", "main");
  assert.ok(push.ok, push.output);
  assert.match(givenToOwnHooks(repository), /given: .*COMMIT_EDITMSG\n/);
  assert.match(
    givenToOwnHooks(repository),
    /given: origin .+\nrefs\/heads\/main [0-9a-f]{40} refs\/heads\/main [0-9a-f]{40}\n/,
  );

  // A profile that the last commit holds counts where the folder has lost it: taking the file away opens nothing.
  commitFile(repository, "honsha.json", "{}\n");
  rmSync(join(repository, "honsha.json"));
  assert.equal(tryGit(repository, "commit", "--allow-empty", "--message", "Add the form").ok, false);
  assert.match(tryGit(repository, "push", "origin", "main").output, /a push to `main` is refused/);
  // And the branch that it names is still the one that only the person moves.
  commitFile(repository, "honsha.json", '{\n  "defaultBranch": "trunk"\n}\n');
  mustGit(repository, "push", "origin", "main:trunk");
  rmSync(join(repository, "honsha.json"));
  commitFile(repository, "third.txt", "three\n");
  assert.match(tryGit(repository, "push", "origin", "main:trunk").output, /a push to `trunk` is refused/);
});

test("a profile that the last commit holds as a symbolic link is none to the hooks", () => {
  const remote = temporaryOrigin();
  const repository = temporaryRepository();
  mustGit(repository, "remote", "add", "origin", remote);
  for (const name of ["pre-push", "commit-msg"] as const) assert.equal(ensureHook(repository, name), "placed");
  // The link is written in git's own tree, as a clone would hold it: the folder needs none for it.
  writeFileSync(join(repository, "target.txt"), "../elsewhere/honsha.json");
  const blob = mustGit(repository, "hash-object", "-w", "target.txt");
  rmSync(join(repository, "target.txt"));
  mustGit(repository, "update-index", "--add", "--cacheinfo", `120000,${blob},honsha.json`);
  mustGit(repository, "commit", "--message", "Add the link");
  assert.match(mustGit(repository, "ls-tree", "HEAD", "honsha.json"), /^120000 /);
  const made = tryGit(repository, "commit", "--allow-empty", "--message", "Add the form");
  assert.ok(made.ok, made.output);
  mustGit(repository, "push", "origin", "main");
  mustGit(repository, "commit", "--allow-empty", "--message", "Add more");
  const push = tryGit(repository, "push", "origin", "main");
  assert.ok(push.ok, push.output);
});

test("a profile that is a symbolic link in the folder is none to the hooks, and is not read", (t) => {
  const remote = temporaryOrigin();
  const repository = temporaryRepository();
  mustGit(repository, "remote", "add", "origin", remote);
  for (const name of ["pre-push", "commit-msg"] as const) assert.equal(ensureHook(repository, name), "placed");
  const outside = join(temporaryFolder(), "honsha.json");
  writeFileSync(outside, '{\n  "defaultBranch": "trunk"\n}\n');
  try {
    symlinkSync(outside, join(repository, "honsha.json"));
  } catch {
    t.skip("this machine lets no link be made");
    return;
  }
  writeFileSync(join(repository, ".gitignore"), "honsha.json\n");
  mustGit(repository, "add", ".gitignore");
  const made = tryGit(repository, "commit", "--message", "Add the list");
  assert.ok(made.ok, made.output);
  mustGit(repository, "push", "origin", "main", "main:trunk");
  mustGit(repository, "commit", "--allow-empty", "--message", "Add more");
  const push = tryGit(repository, "push", "origin", "main", "main:trunk");
  assert.ok(push.ok, push.output);

  // Where the last commit holds the profile as a file, it is the one that counts, and the link's is still not read.
  rmSync(join(repository, "honsha.json"));
  rmSync(join(repository, ".gitignore"));
  mustGit(repository, "add", "--all");
  mustGit(repository, "commit", "--message", "Drop the list");
  commitFile(repository, "honsha.json", "{}\n");
  rmSync(join(repository, "honsha.json"));
  symlinkSync(outside, join(repository, "honsha.json"));
  assert.equal(tryGit(repository, "commit", "--allow-empty", "--message", "Add the form").ok, false);
  mustGit(repository, "commit", "--allow-empty", "--message", "chore: go on");
  assert.match(tryGit(repository, "push", "origin", "main").output, /a push to `main` is refused/);
  assert.ok(tryGit(repository, "push", "origin", "main:trunk").ok);
});

function checkedRepository(): string {
  const repository = joinedRepository();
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
