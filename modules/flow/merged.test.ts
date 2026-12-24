import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { mustGit } from "../../base/git.ts";
import { commitFile, isolateGit, joinedProject, temporaryFolder, temporaryRepository } from "../../base/testing.ts";
import { heldInOwnCommits } from "./merged.ts";
import { workClear } from "./update.ts";
import { capture, hosted, landOnHost, open, unknown, PASSES } from "./work-testing.ts";
import { test } from "node:test";

isolateGit();

/** A work opened in a worktree of its own, as a session's, with its file committed. */
function workInTree(repository: string, slug: string): { tree: string; branch: string } {
  const tree = join(temporaryFolder(), slug);
  mustGit(repository, "worktree", "add", "--quiet", "--detach", tree, "main");
  open(tree, slug);
  mustGit(tree, "add", "--all");
  mustGit(tree, "commit", "--quiet", "--message", `docs(work): open ${slug}`);
  return { tree, branch: mustGit(tree, "branch", "--show-current") };
}

/** The person's merge of a work's branch on the host, by a merge commit, from a clone of their own. */
function mergeOnHost(host: string, branch: string): void {
  const person = temporaryFolder();
  mustGit(person, "clone", "--quiet", host, ".");
  mustGit(person, "fetch", "--quiet", "origin", branch);
  mustGit(person, "merge", "--quiet", "--no-ff", "--message", `Merge ${branch}`, "FETCH_HEAD");
  mustGit(person, "push", "--quiet", "origin", "main");
}

const mergeHere = (repository: string, branch: string): void => {
  mustGit(repository, "merge", "--quiet", "--no-ff", "--message", `Merge ${branch}`, branch);
};

/** What archiving a work's session leaves: its worktree on no branch, at the commit where the branch stands. */
const archive = (tree: string): void => {
  mustGit(tree, "switch", "--quiet", "--detach");
};

/** The person's merge of a work's branch on the host as one commit of the host's own, from a clone of theirs. */
function squashOnHost(host: string, branch: string): void {
  const person = temporaryFolder();
  mustGit(person, "clone", "--quiet", host, ".");
  mustGit(person, "fetch", "--quiet", "origin", branch);
  mustGit(person, "merge", "--quiet", "--squash", "FETCH_HEAD");
  mustGit(person, "commit", "--quiet", "--message", `feat: ${branch}, as one commit`);
  mustGit(person, "push", "--quiet", "origin", "main");
}

const squashHere = (repository: string, branch: string): void => {
  mustGit(repository, "merge", "--quiet", "--squash", branch);
  mustGit(repository, "commit", "--quiet", "--message", `feat: ${branch}, as one commit`);
};

/** The line of a branch that stays since the default branch lacks commits of it, and nothing shows that it holds their changes. */
const leftBranch = (name: string, commits: string): RegExp =>
  new RegExp(`^left {5}work/${name}: its work is merged, and it holds ${commits} that main lacks$`, "m");

/** The line of a worktree on no branch that is taken for a work's, and stays for a reason of its own. */
const leftOfWork = (name: string, folder: string, reason: string): RegExp =>
  new RegExp(`^left {5}the worktree .*/${folder}, of work/${name}, on no branch at its tip: ${reason}$`, "m");

test("once the person merged a work on the host, clearing takes away its worktree, its branch and origin's ref of it", () => {
  const { repository, host } = hosted();
  const { tree, branch } = workInTree(repository, "first");
  mustGit(tree, "push", "--quiet", "origin", branch);
  mkdirSync(join(tree, "node_modules", "package"), { recursive: true });
  writeFileSync(join(tree, "node_modules", "package", "index.js"), "one\n");
  const outside = temporaryFolder();
  writeFileSync(join(outside, "precious.txt"), "kept\n");
  symlinkSync(outside, join(tree, "node_modules", "link"), "junction");
  mergeOnHost(host, branch);

  const shown = capture((log) => workClear(repository, log));
  assert.match(shown, /^updated {2}main to origin\/main$/m);
  assert.match(shown, /^cleared {2}the worktree .*\/first, of work\/0001-first$/m);
  assert.match(shown, /^cleared {2}work\/0001-first, which main holds$/m);
  assert.match(shown, /^cleared {2}origin\/work\/0001-first, which main holds$/m);
  assert.ok(!existsSync(tree), "the worktree's folder is still there");
  assert.equal(readFileSync(join(outside, "precious.txt"), "utf8"), "kept\n");
  assert.equal(mustGit(repository, "branch", "--list", "--all", "*work/*"), "");
  assert.equal(mustGit(repository, "worktree", "list").split("\n").length, 1);

  // Nothing is left: it says so, and changes nothing.
  assert.equal(
    capture((log) => workClear(repository, log)),
    "nothing to clear: no merged work left a branch or a worktree here",
  );
});

test("clearing leaves, with the reason, what holds anything that the default branch lacks, and touches no work that is not merged", () => {
  const repository = joinedProject();
  commitFile(repository, ".gitignore", "node_modules/\n");
  const changed = workInTree(repository, "changed");
  const locked = workInTree(repository, "locked");
  const running = workInTree(repository, "running");
  const later = workInTree(repository, "later");
  const notMerged = workInTree(repository, "not-merged");
  const inMain = workInTree(repository, "in-main");
  for (const each of [changed, locked, running, later, inMain]) mergeHere(repository, each.branch);
  writeFileSync(join(changed.tree, "draft.txt"), "not committed\n");
  mustGit(repository, "worktree", "lock", locked.tree);
  commitFile(later.tree, "after.txt", "a commit after the merge\n");
  rmSync(inMain.tree, { recursive: true, force: true });
  mustGit(repository, "worktree", "prune");
  mustGit(repository, "switch", "--quiet", inMain.branch);
  const branches = mustGit(repository, "branch", "--list", "work/*");

  const shown = capture((log) => workClear(running.tree, log));
  assert.match(
    shown,
    /^left {5}the worktree .*\/changed, of work\/0001-changed: it holds changes that are not committed$/m,
  );
  assert.match(shown, /^left {5}the worktree .*\/locked, of work\/0002-locked: it is locked$/m);
  assert.match(
    shown,
    /^left {5}the worktree .*\/running, of work\/0003-running: it holds the folder that runs the command$/m,
  );
  assert.match(shown, /^left {5}work\/0004-later: its work is merged, and it holds 1 commit that main lacks$/m);
  assert.match(shown, /^left {5}the worktree .+, of work\/0006-in-main: it is the repository's main folder$/m);
  assert.doesNotMatch(shown, /not-merged|^cleared/m);
  assert.equal(mustGit(repository, "branch", "--list", "work/*"), branches);
  assert.ok(existsSync(join(changed.tree, "draft.txt")));
  assert.ok(existsSync(join(notMerged.tree, "docs", "work", "0005-not-merged.md")));
});

test("a work that the host merged as one commit of its own is cleared: its worktree, its branch and origin's ref of it", () => {
  const { repository, host } = hosted();
  const { tree, branch } = workInTree(repository, "first");
  commitFile(tree, "feature.txt", "one\ntwo\n");
  mustGit(tree, "push", "--quiet", "origin", branch);
  squashOnHost(host, branch);

  const shown = capture((log) => workClear(repository, log));
  assert.match(
    shown,
    /^updated {2}main to origin\/main\ncleared {2}the worktree .*\/first, of work\/0001-first\ncleared {2}work\/0001-first, whose changes main holds in commits of its own\ncleared {2}origin\/work\/0001-first, whose changes main holds in commits of its own$/,
  );
  assert.ok(!existsSync(tree), "the worktree's folder is still there");
  assert.equal(mustGit(repository, "branch", "--list", "--all", "*work/*"), "");
  assert.equal(mustGit(repository, "worktree", "list").split("\n").length, 1);
  assert.equal(readFileSync(join(repository, "feature.txt"), "utf8"), "one\ntwo\n");
});

test("a work that the host merged as one commit stays, with its worktree, where its branch or the default one changed a file of it since", () => {
  const { repository, host } = hosted();
  const later = workInTree(repository, "later");
  const again = workInTree(repository, "again");
  const removed = workInTree(repository, "removed");
  const merging = workInTree(repository, "merging");
  const done = workInTree(repository, "done");
  commitFile(again.tree, "again.txt", "one\ntwo\n");
  commitFile(removed.tree, "removed.txt", "one\n");
  for (const each of [later, again, removed, merging, done]) {
    mustGit(each.tree, "push", "--quiet", "origin", each.branch);
    squashOnHost(host, each.branch);
  }
  // A commit on the branch after the host's.
  commitFile(later.tree, "after.txt", "a commit after the merge\n");
  // A commit on the default branch that changes a line of the work again: the branch's tip is no more what it holds.
  landOnHost(host, { "again.txt": "one\nanother two\n" });
  // A commit on the branch that takes out a file that the work added, which a merge of the two would pass over.
  mustGit(removed.tree, "rm", "--quiet", "removed.txt");
  mustGit(removed.tree, "commit", "--quiet", "--message", "chore: take the file out");
  // A merge commit on the branch that changes a file which no other commit of it touched.
  mustGit(merging.tree, "fetch", "--quiet", "origin", "main");
  mustGit(merging.tree, "merge", "--quiet", "--no-ff", "--no-commit", "FETCH_HEAD");
  writeFileSync(join(merging.tree, ".gitignore"), "node_modules/\ndist/\n");
  mustGit(merging.tree, "add", ".gitignore");
  mustGit(merging.tree, "commit", "--quiet", "--message", "Merge main, and ignore dist");

  const shown = capture((log) => workClear(repository, log));
  assert.match(shown, leftBranch("0001-later", "2 commits"));
  assert.match(shown, leftBranch("0002-again", "2 commits"));
  assert.match(shown, leftBranch("0003-removed", "3 commits"));
  assert.match(shown, leftBranch("0004-merging", "2 commits"));
  assert.equal(shown.match(/^left/gm)?.length, 4, shown);
  // The one that nothing changed since is cleared in the same run, and no other.
  assert.match(shown, /^cleared {2}the worktree .*\/done, of work\/0005-done$/m);
  assert.match(shown, /^cleared {2}work\/0005-done, whose changes main holds in commits of its own$/m);
  assert.match(shown, /^cleared {2}origin\/work\/0005-done, whose changes main holds in commits of its own$/m);
  // Origin's ref of a branch that went on here stands where the host merged it, and goes as that of a merged one does.
  for (const each of [later, removed, merging]) {
    assert.ok(
      shown.includes(`\ncleared  origin/${each.branch}, whose changes main holds in commits of its own`),
      each.branch,
    );
  }
  assert.equal(shown.match(/^cleared/gm)?.length, 6, shown);
  assert.equal(
    mustGit(repository, "branch", "--list", "--format=%(refname:short)", "work/*"),
    [later, again, removed, merging].map((each) => each.branch).join("\n"),
  );
  for (const each of [later, again, removed, merging])
    assert.ok(existsSync(join(each.tree, ".gitignore")), `${each.tree} is gone`);
  // Origin's ref of a work whose file the default branch changed again stays too, with no line of its own.
  assert.equal(
    mustGit(repository, "branch", "--list", "--remotes", "--format=%(refname:short)", "origin/work/*"),
    `origin/${again.branch}`,
  );
});

test("a work of a thousand files that was merged as one commit is cleared: git is given their paths in groups", () => {
  const repository = joinedProject();
  const { tree, branch } = workInTree(repository, "many");
  const names = Array.from(
    { length: 1000 },
    (_, index) => `generated/a-file-of-the-work-with-a-long-name-${String(index).padStart(4, "0")}.txt`,
  );
  assert.ok(names.join("").length > 32_767);
  mkdirSync(join(tree, "generated"));
  for (const name of names) writeFileSync(join(tree, name), `${name}\n`);
  mustGit(tree, "add", "--all");
  mustGit(tree, "commit", "--quiet", "--message", "feat: add a thousand files");
  squashHere(repository, branch);

  const shown = capture((log) => workClear(repository, log));
  assert.match(shown, /^cleared {2}work\/0001-many, whose changes main holds in commits of its own$/m);
  assert.doesNotMatch(shown, /^left/m);
  assert.ok(!existsSync(tree));

  // One of the thousand that differs keeps the work, wherever its group is.
  const other = workInTree(repository, "many-more");
  for (const name of names) writeFileSync(join(other.tree, name), `${name}, again\n`);
  mustGit(other.tree, "commit", "--quiet", "--all", "--message", "feat: change a thousand files");
  squashHere(repository, other.branch);
  commitFile(other.tree, names.at(-1) ?? "", "changed after the merge\n");
  assert.match(
    capture((log) => workClear(repository, log)),
    leftBranch("0002-many-more", "3 commits"),
  );
});

test("in a project whose root is a folder of the repository, a commit made after the host's one commit keeps the work", () => {
  const repository = temporaryRepository();
  commitFile(repository, "app/honsha.json", `${JSON.stringify({ verify: [PASSES] })}\n`);
  const app = join(repository, "app");
  const tree = join(temporaryFolder(), "first");
  mustGit(repository, "worktree", "add", "--quiet", "--detach", tree, "main");
  open(join(tree, "app"), "first");
  mustGit(tree, "add", "--all");
  mustGit(tree, "commit", "--quiet", "--message", "docs(work): open first");
  commitFile(tree, "app/feature.txt", "one\n");
  squashHere(repository, "work/0001-first");
  commitFile(tree, "app/feature.txt", "one\nand a line after the merge\n");

  const shown = capture((log) => workClear(app, log));
  assert.match(shown, leftBranch("0001-first", "3 commits"));
  assert.doesNotMatch(shown, /^cleared/m);
  assert.equal(mustGit(tree, "branch", "--show-current"), "work/0001-first");

  // Once the default branch holds that too, in a commit of its own, the work is cleared.
  commitFile(repository, "app/feature.txt", "one\nand a line after the merge\n");
  assert.match(
    capture((log) => workClear(app, log)),
    /^cleared {2}work\/0001-first, whose changes main holds in commits of its own$/m,
  );
});

test("in a project whose root is a folder of the repository, a commit outside the folder is one of the branch's, whatever git leaves out", () => {
  const repository = temporaryRepository();
  commitFile(repository, "app/honsha.json", "{}\n");
  mustGit(repository, "config", "diff.relative", "true");
  mustGit(repository, "switch", "--create", "side");
  commitFile(repository, "app/one.txt", "one\n");
  commitFile(repository, "outside.txt", "one\n");
  mustGit(repository, "switch", "main");
  commitFile(repository, "app/one.txt", "one\n");
  assert.equal(heldInOwnCommits(join(repository, "app"), "refs/heads/main", "refs/heads/side"), "not");
});

test("a branch whose commits name no file, as one with an empty commit after its merge, shows no merge as one commit and stays", () => {
  const repository = joinedProject();
  const { tree, branch } = workInTree(repository, "first");
  mergeHere(repository, branch);
  mustGit(tree, "commit", "--quiet", "--allow-empty", "--message", "chore: nothing");
  assert.equal(heldInOwnCommits(repository, "refs/heads/main", `refs/heads/${branch}`), "not");
  assert.equal(
    capture((log) => workClear(repository, log)),
    "left     work/0001-first: its work is merged, and it holds 1 commit that main lacks",
  );
});

test("a file whose name begins with a space is compared by that name, as git wrote it", () => {
  const repository = joinedProject();
  commitFile(repository, " lead.txt", "one\n");
  const { tree, branch } = workInTree(repository, "first");
  squashHere(repository, branch);
  assert.equal(heldInOwnCommits(repository, "refs/heads/main", `refs/heads/${branch}`), "held");
  // The newest commit's first path is the first that git names: trimmed, it would be a file that neither side holds.
  commitFile(tree, " lead.txt", "one\nand a line after the merge\n");
  assert.equal(heldInOwnCommits(repository, "refs/heads/main", `refs/heads/${branch}`), "not");
});

test("a commit that moves a submodule is one of the branch's, whatever git is set to pass over", () => {
  const repository = joinedProject();
  mustGit(repository, "config", "diff.ignoreSubmodules", "all");
  const { tree, branch } = workInTree(repository, "first");
  squashHere(repository, branch);
  mustGit(tree, "update-index", "--add", "--cacheinfo", `160000,${mustGit(tree, "rev-parse", "HEAD")},part`);
  mustGit(tree, "commit", "--message", "chore: add the part");
  assert.equal(heldInOwnCommits(repository, "refs/heads/main", `refs/heads/${branch}`), "not");
});

test("where git cannot say whether the default branch holds a branch's changes, the branch stays, with what git said", () => {
  const repository = joinedProject();
  const { tree, branch } = workInTree(repository, "first");
  mergeHere(repository, branch);
  commitFile(tree, "after.txt", "a commit after the merge\n");
  // The tree of the branch's last commit is lost: git still lists the commit, and cannot name what it changed.
  const lost = mustGit(repository, "rev-parse", `${branch}^{tree}`);
  rmSync(join(repository, ".git", "objects", lost.slice(0, 2), lost.slice(2)), { force: true });
  const held = heldInOwnCommits(repository, "refs/heads/main", `refs/heads/${branch}`);
  assert.ok(typeof held === "object" && held.unsure !== "" && !held.unsure.includes("\n"), JSON.stringify(held));
  const shown = capture((log) => workClear(repository, log));
  assert.equal(
    shown,
    `left     work/0001-first: its work is merged, and it holds 1 commit that main lacks; git could not say whether main holds its changes (${held.unsure})`,
  );
  assert.equal(mustGit(repository, "branch", "--list", "--format=%(refname:short)", "work/*"), branch);
});

test("once the person merged a work on the host, clearing takes away its worktree that archiving its session left on no branch", () => {
  const { repository, host } = hosted();
  const { tree, branch } = workInTree(repository, "first");
  // Another work's file, whose branch is made at the same commit below: the worktree is taken for one work alone.
  commitFile(tree, "docs/work/0002-twin.md", "# 0002 Twin\n");
  mustGit(tree, "push", "--quiet", "origin", branch);
  mkdirSync(join(tree, "node_modules", "package"), { recursive: true });
  writeFileSync(join(tree, "node_modules", "package", "index.js"), "one\n");
  const outside = temporaryFolder();
  writeFileSync(join(outside, "precious.txt"), "kept\n");
  symlinkSync(outside, join(tree, "node_modules", "link"), "junction");
  mergeOnHost(host, branch);
  archive(tree);
  mustGit(repository, "branch", "work/0002-twin", branch);

  const shown = capture((log) => workClear(repository, log));
  assert.match(shown, /^cleared {2}the worktree .*\/first, of work\/0001-first, on no branch at its tip$/m);
  assert.match(shown, /^cleared {2}work\/0001-first, which main holds$/m);
  assert.match(shown, /^cleared {2}origin\/work\/0001-first, which main holds$/m);
  assert.match(shown, /^cleared {2}work\/0002-twin, which main holds$/m);
  assert.doesNotMatch(shown, /^left/m);
  assert.ok(!existsSync(tree), "the worktree's folder is still there");
  assert.equal(readFileSync(join(outside, "precious.txt"), "utf8"), "kept\n");
  assert.equal(mustGit(repository, "branch", "--list", "--all", "*work/*"), "");
  assert.equal(mustGit(repository, "worktree", "list").split("\n").length, 1);
});

test("a worktree on no branch is taken for a merged work's only where it alone stands at the work's tip, and where it holds nothing", () => {
  const repository = joinedProject();
  commitFile(repository, ".gitignore", "node_modules/\n");
  const first = mustGit(repository, "rev-parse", "HEAD");
  const changed = workInTree(repository, "changed");
  const locked = workInTree(repository, "locked");
  const running = workInTree(repository, "running");
  const twins = workInTree(repository, "twins");
  for (const each of [changed, locked, running, twins]) {
    mergeHere(repository, each.branch);
    archive(each.tree);
  }
  writeFileSync(join(changed.tree, "draft.txt"), "not committed\n");
  mustGit(repository, "worktree", "lock", locked.tree);
  // Another worktree at the twins' tip, and one that a person keeps to look at the past, at a commit that main holds.
  const look = join(temporaryFolder(), "look");
  mustGit(repository, "worktree", "add", "--quiet", "--detach", look, twins.branch);
  const past = join(temporaryFolder(), "past");
  mustGit(repository, "worktree", "add", "--quiet", "--detach", past, first);
  // A work merged by a fast-forward: main stands at its tip, where a session stands to open a work. It is opened by
  // hand, since `honsha work new` would clear the others before the clearing under test.
  const fast = join(temporaryFolder(), "fast");
  mustGit(repository, "worktree", "add", "--quiet", "-b", "work/0005-fast", fast, "main");
  commitFile(fast, "docs/work/0005-fast.md", "# 0005 Fast\n");
  mustGit(repository, "merge", "--quiet", "--ff-only", "work/0005-fast");
  archive(fast);
  const branches = mustGit(repository, "branch", "--list", "work/*");

  const shown = capture((log) => workClear(running.tree, log));
  assert.match(shown, leftOfWork("0001-changed", "changed", "it holds changes that are not committed"));
  assert.match(shown, leftOfWork("0002-locked", "locked", "it is locked"));
  assert.match(shown, leftOfWork("0003-running", "running", "it holds the folder that runs the command"));
  const twice = "another worktree on no branch stands at that commit too, so which is the work's is not known";
  assert.match(shown, unknown("0004-twins", "twins", twice));
  assert.match(shown, unknown("0004-twins", "look", twice));
  assert.match(shown, unknown("0005-fast", "fast", "main stands at that commit too, as where a work is opened"));
  assert.doesNotMatch(shown, /past|^cleared/m);
  assert.equal(mustGit(repository, "branch", "--list", "work/*"), branches);
  for (const folder of [changed.tree, locked.tree, twins.tree, look, past, fast]) {
    assert.ok(existsSync(join(folder, ".gitignore")), `${folder} is gone`);
  }
});

test("a worktree on no branch is taken for one work at most, where it stays as where it goes", () => {
  const repository = joinedProject();
  commitFile(repository, ".gitignore", "node_modules/\n");
  const kept = workInTree(repository, "kept");
  // Another work's file, whose branch is made at the same commit below.
  commitFile(kept.tree, "docs/work/0002-twin.md", "# 0002 Twin\n");
  mergeHere(repository, kept.branch);
  archive(kept.tree);
  mustGit(repository, "worktree", "lock", kept.tree);
  mustGit(repository, "branch", "work/0002-twin", kept.branch);

  const shown = capture((log) => workClear(repository, log));
  assert.equal(shown.match(/the worktree/g)?.length, 1, shown);
  assert.match(shown, leftOfWork("0001-kept", "kept", "it is locked"));
  assert.match(shown, /^cleared {2}work\/0002-twin, which main holds$/m);
  assert.equal(mustGit(repository, "branch", "--list", "work/*"), "work/0001-kept");
});

test("a new work drops the empty branch that it starts from, then clears what merged works left, and opens whatever is left", () => {
  const repository = joinedProject();
  commitFile(repository, ".gitignore", "node_modules/\n");
  const done = workInTree(repository, "done");
  const kept = workInTree(repository, "kept");
  const archived = workInTree(repository, "archived");
  for (const each of [done, kept, archived]) mergeHere(repository, each.branch);
  mustGit(repository, "worktree", "lock", kept.tree);
  archive(archived.tree);
  const tree = join(temporaryFolder(), "session");
  mustGit(repository, "worktree", "add", "--quiet", "-b", "session", tree);

  const shown = open(tree, "next").join("\n");
  assert.match(shown, /^cleared {2}session, which the work started from and which held nothing of its own$/m);
  assert.match(shown, /^cleared {2}the worktree .*\/done, of work\/0001-done$/m);
  assert.match(shown, /^cleared {2}work\/0001-done, which main holds$/m);
  assert.match(shown, /^left {5}the worktree .*\/kept, of work\/0002-kept: it is locked$/m);
  assert.match(shown, /^cleared {2}the worktree .*\/archived, of work\/0003-archived, on no branch at its tip$/m);
  assert.match(shown, /^cleared {2}work\/0003-archived, which main holds$/m);
  assert.equal(mustGit(tree, "branch", "--show-current"), "work/0004-next");
  assert.ok(existsSync(join(tree, "docs", "work", "0004-next.md")));
  assert.equal(mustGit(repository, "branch", "--list", "session"), "");
  assert.ok(!existsSync(done.tree));
  assert.ok(!existsSync(archived.tree));

  // A branch that follows another is not the new worktree's alone: it stays.
  const tracked = join(temporaryFolder(), "tracked");
  mustGit(repository, "worktree", "add", "--quiet", "-b", "tracked", tracked);
  mustGit(repository, "branch", "--quiet", "--set-upstream-to", "main", "tracked");
  assert.doesNotMatch(open(tracked, "other").join("\n"), /tracked/);
  assert.equal(mustGit(repository, "branch", "--list", "tracked"), "tracked");
});

test("clearing where the default branch that the profile names is not a branch clears nothing, and says who corrects it", () => {
  const repository = joinedProject({ verify: [PASSES], defaultBranch: "trunk" });
  assert.throws(
    () => workClear(repository, () => {}),
    /`trunk`, the default branch that honsha\.json names, is not a branch here, so nothing is cleared: the person corrects `defaultBranch` there/,
  );
});
