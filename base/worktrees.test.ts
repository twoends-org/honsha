import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { mustGit } from "./git.ts";
import { commitFile, isolateGit, temporaryFolder, temporaryRepository } from "./testing.ts";
import { removeWorktree, treeAt, type Worktree, worktrees } from "./worktrees.ts";

isolateGit();

/** A folder by its one name: git writes a short name, as Windows gives a temporary folder, in full. */
const real = (folder: string): string => realpathSync.native(folder);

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

/** A repository whose `node_modules` git ignores, with a worktree on a branch of its own. */
function withWorktree(branch = "session"): { repository: string; tree: string } {
  const repository = temporaryRepository();
  commitFile(repository, ".gitignore", "node_modules/\n");
  const tree = join(temporaryFolder(), "tree");
  mustGit(repository, "worktree", "add", "--quiet", "-b", branch, tree);
  return { repository, tree };
}

/** The worktree that git lists at a folder. */
function listed(repository: string, folder: string): Worktree {
  const found = worktrees(repository)?.find((tree) => !tree.main && real(tree.folder) === real(folder));
  assert.ok(found, `git lists no worktree at ${folder}`);
  return found;
}

const registered = (repository: string): number => worktrees(repository)?.length ?? 0;

test("a worktree that git would remove goes, its folder and its record, and a link in it to a folder outside is not followed", () => {
  const { repository, tree } = withWorktree();
  const outside = temporaryFolder();
  writeFileSync(join(outside, "precious.txt"), "kept\n");
  mkdirSync(join(tree, "node_modules", "package"), { recursive: true });
  writeFileSync(join(tree, "node_modules", "package", "index.js"), "one\n");
  // A junction on Windows, which it makes without rights, and a link to a folder elsewhere.
  symlinkSync(outside, join(tree, "node_modules", "link"), "junction");
  const entry = listed(repository, tree);

  assert.equal(removeWorktree(repository, entry), null);
  assert.ok(!existsSync(tree), "the worktree's folder is still there");
  assert.equal(registered(repository), 1);
  assert.equal(readFileSync(join(outside, "precious.txt"), "utf8"), "kept\n");
  assert.equal(
    mustGit(repository, "branch", "--list", "session"),
    "session",
    "the branch is not the removal's to take",
  );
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

test("a worktree that holds the folder that runs, or another worktree, stays", () => {
  const { repository, tree } = withWorktree();
  const inner = join(tree, "node_modules", "inner");
  mustGit(repository, "worktree", "add", "--quiet", "-b", "inner", inner);
  assert.match(removeWorktree(repository, listed(repository, tree)) ?? "", /holds another worktree/);
  assert.match(removeWorktree(inner, listed(repository, tree)) ?? "", /holds the folder that runs the command/);
  assert.ok(existsSync(join(inner, ".gitignore")));
  assert.equal(registered(repository), 3);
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
