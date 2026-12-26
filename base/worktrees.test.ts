import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { listed, real, registered, withWorktree } from "./worktrees-testing.ts";
import { mustGit } from "./git.ts";
import { commitFile, isolateGit, temporaryFolder, temporaryRepository } from "./testing.ts";
import { removeWorktree, treeAt, worktrees } from "./worktrees.ts";

isolateGit();

test("the worktrees are listed as git holds them: the main one first, each with its branch, its commit and its lock", () => {
  const repository = temporaryRepository();
  commitFile(repository, "a.txt", "one\n");
  const first = mustGit(repository, "rev-parse", "HEAD");
  commitFile(repository, "b.txt", "two\n");
  const second = mustGit(repository, "rev-parse", "HEAD");
  const parent = temporaryFolder();
  const named = join(parent, "one with a space");
  const loose = join(parent, "two");
  mustGit(repository, "worktree", "add", "--quiet", "-b", "session", named);
  mustGit(repository, "worktree", "add", "--quiet", "--detach", loose, first);
  mustGit(repository, "worktree", "lock", "--reason", "kept\nfor a reason of two lines", loose);

  const found = worktrees(repository);
  assert.deepEqual(
    found?.map(({ branch, head, locked, main }) => ({ branch, head, locked, main })),
    [
      { branch: "refs/heads/main", head: second, locked: false, main: true },
      { branch: "refs/heads/session", head: second, locked: false, main: false },
      { branch: null, head: first, locked: true, main: false },
    ],
  );
  assert.deepEqual(
    found?.slice(1).map((tree) => real(tree.folder)),
    [named, loose].map(real),
  );
  assert.equal(worktrees(temporaryFolder()), null);
});

test("a worktree whose folder is gone is only forgotten", () => {
  const { repository, tree } = withWorktree();
  const entry = listed(repository, tree);
  rmSync(tree, { recursive: true, force: true });
  assert.equal(removeWorktree(repository, entry), null);
  assert.equal(registered(repository), 1);
});

test("a worktree that holds anything not committed, or that is locked, stays with the reason", () => {
  const { repository, tree } = withWorktree();
  writeFileSync(join(tree, "new.txt"), "untracked\n");
  assert.match(removeWorktree(repository, listed(repository, tree)) ?? "", /holds changes that are not committed/);
  rmSync(join(tree, "new.txt"));
  writeFileSync(join(tree, ".gitignore"), "changed\n");
  assert.match(removeWorktree(repository, listed(repository, tree)) ?? "", /holds changes that are not committed/);
  mustGit(tree, "checkout", "--", ".gitignore");

  mustGit(repository, "worktree", "lock", tree);
  assert.match(removeWorktree(repository, listed(repository, tree)) ?? "", /it is locked/);
  mustGit(repository, "worktree", "unlock", tree);
  assert.ok(existsSync(join(tree, ".gitignore")));
  assert.equal(registered(repository), 2);
});

test("a worktree that holds a submodule stays, as git leaves it", () => {
  const { repository, tree } = withWorktree();
  // Where git keeps the submodules of a worktree, once one is taken out there.
  mkdirSync(resolve(tree, mustGit(tree, "rev-parse", "--git-path", "modules")), { recursive: true });
  assert.match(removeWorktree(repository, listed(repository, tree)) ?? "", /holds a submodule/);
  assert.ok(existsSync(join(tree, ".gitignore")));
});

test("a folder that is no longer the worktree that git lists there, on its branch, stays", () => {
  const { repository, tree } = withWorktree();
  const entry = listed(repository, tree);
  mustGit(tree, "switch", "--quiet", "--create", "other");
  assert.match(removeWorktree(repository, entry) ?? "", /is on other now, not on session/);

  // Its `.git` gone, the folder answers for no repository of git's, or for one above it.
  rmSync(join(tree, ".git"));
  assert.match(removeWorktree(repository, listed(repository, tree)) ?? "", /is not that worktree of the repository/);
  assert.ok(existsSync(join(tree, ".gitignore")));

  const main = worktrees(repository)?.[0];
  assert.ok(main);
  assert.match(removeWorktree(repository, main) ?? "", /repository's main folder/);
});

/** The commit that a folder stands on, as git shortens it. */
const at = (folder: string): string => mustGit(folder, "rev-parse", "--short", "HEAD");

test("a worktree on no branch goes where it is still at the commit that git listed, and stays where it moved", () => {
  const { repository, tree } = withWorktree();
  mustGit(tree, "switch", "--quiet", "--detach");
  const entry = listed(repository, tree);
  const was = at(tree);

  // Another commit, then a branch: the folder is no longer where git listed it.
  commitFile(tree, "c.txt", "three\n");
  assert.equal(removeWorktree(repository, entry), `it is at ${at(tree)} on no branch now, not at ${was} on no branch`);
  mustGit(tree, "switch", "--quiet", "--create", "other");
  assert.equal(removeWorktree(repository, entry), `it is on other now, not at ${was} on no branch`);
  assert.ok(existsSync(join(tree, "c.txt")));

  mustGit(tree, "switch", "--quiet", "--detach");
  assert.equal(removeWorktree(repository, listed(repository, tree)), null);
  assert.ok(!existsSync(tree), "the worktree's folder is still there");
  assert.equal(registered(repository), 1);
});

/** A deletion that fails, as Windows fails one of a folder that a running program holds. */
const held = (): void => {
  throw new Error("EBUSY: resource busy or locked");
};

test("a folder that cannot be removed whole, as one that a running program holds on Windows, stays known to git", () => {
  const { repository, tree } = withWorktree();
  assert.equal(
    removeWorktree(repository, listed(repository, tree), held),
    "its folder could not be removed whole, and what is left of it stays: EBUSY: resource busy or locked",
  );
  assert.equal(registered(repository), 2);
  assert.ok(existsSync(join(tree, ".gitignore")));
});

test("a commit is read in a copy that goes, and a worktree whose folder is away meanwhile is not forgotten", () => {
  const repository = temporaryRepository();
  commitFile(repository, "a.txt", "one\n");
  const away = join(temporaryFolder(), "away");
  mustGit(repository, "worktree", "add", "--quiet", "--detach", away);
  renameSync(away, `${away}-elsewhere`);
  assert.equal(
    treeAt(repository, "HEAD", (tree) => readFileSync(join(tree, "a.txt"), "utf8")),
    "one\n",
  );
  assert.equal(worktrees(repository)?.length, 2);
});
