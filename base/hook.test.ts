import assert from "node:assert/strict";
import { mkdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { mustGit } from "./git.ts";
import { guardedRoot } from "./hook.ts";
import { commitFile, isolateGit, temporaryFolder, temporaryRepository } from "./testing.ts";

isolateGit();

/** Where a path leads: git may name a folder in a form other than Node's, as by its long name on Windows. */
function real(path: string | null): string | null {
  return path === null ? null : realpathSync.native(path);
}

test("a project is guarded by its own profile, and a worktree without one by its repository's", () => {
  const repository = temporaryRepository();
  commitFile(repository, "README.md", "# A project\n");
  mustGit(repository, "branch", "side");
  commitFile(repository, "honsha.json", "{}\n");
  mkdirSync(join(repository, "src"));
  assert.equal(guardedRoot(join(repository, "src")), repository);
  mustGit(repository, "worktree", "add", ".side", "side");
  assert.equal(real(guardedRoot(join(repository, ".side"))), real(repository));
  // A worktree elsewhere shares the repository as much as one inside its folder.
  const elsewhere = join(temporaryFolder(), "side");
  mustGit(repository, "worktree", "add", "--detach", elsewhere, "side");
  assert.equal(real(guardedRoot(elsewhere)), real(repository));
});

test("a repository without a profile, nested in a project's folder or not, and a folder in none, are not guarded", () => {
  const repository = temporaryRepository();
  commitFile(repository, "honsha.json", "{}\n");
  const nested = join(repository, "vendor", "other");
  mkdirSync(nested, { recursive: true });
  mustGit(nested, "init", "--initial-branch", "main");
  assert.equal(guardedRoot(nested), null);
  assert.equal(guardedRoot(temporaryRepository()), null);
  assert.equal(guardedRoot(temporaryFolder()), null);
  // A folder that is gone is asked of no git: its project is found as for any folder, or none is.
  assert.equal(guardedRoot(join(repository, "gone")), repository);
  assert.equal(guardedRoot(join(nested, "gone")), null);
});

test("a profile below the top of its repository is judged by where neither the top nor the main folder holds one", () => {
  const repository = temporaryRepository();
  commitFile(repository, "part/honsha.json", "{}\n");
  mustGit(repository, "branch", "side");
  const part = join(repository, "part");
  assert.equal(guardedRoot(part), part);
  commitFile(repository, "honsha.json", "{}\n");
  assert.equal(guardedRoot(part), repository);
  // In a worktree whose top holds none, the main folder's comes before it.
  mustGit(repository, "worktree", "add", ".side", "side");
  assert.equal(real(guardedRoot(join(repository, ".side", "part"))), real(repository));
});

test("a worktree of a bare repository is not guarded by a profile beside the repository", () => {
  const source = temporaryRepository();
  commitFile(source, "a.txt", "a\n");
  const holder = temporaryFolder();
  writeFileSync(join(holder, "honsha.json"), "{}\n");
  const bare = join(holder, "repository.git");
  mustGit(holder, "clone", "--bare", source, bare);
  const worktree = join(temporaryFolder(), "main");
  mustGit(bare, "--git-dir=.", "worktree", "add", worktree, "main");
  assert.equal(guardedRoot(worktree), null);
});

/** A repository with one commit and no profile, and a worktree of it elsewhere. */
function withWorktree(): { repository: string; worktree: string } {
  const repository = temporaryRepository();
  commitFile(repository, "README.md", "# A project\n");
  const worktree = join(temporaryFolder(), "tree");
  mustGit(repository, "worktree", "add", "--detach", worktree);
  return { repository, worktree };
}

test("a main folder whose profile is a link guards nothing, as one without a profile: not itself, nor its worktrees", () => {
  const { repository, worktree } = withWorktree();
  // A junction, which Windows lets anyone make; elsewhere a link to a folder.
  symlinkSync(temporaryFolder(), join(repository, "honsha.json"), "junction");
  assert.equal(guardedRoot(repository), null);
  assert.equal(guardedRoot(worktree), null);
});

test("a main folder whose profile is a link to another's profile guards nothing either", (t) => {
  const { repository, worktree } = withWorktree();
  const other = temporaryFolder();
  writeFileSync(join(other, "honsha.json"), "{}\n");
  try {
    symlinkSync(join(other, "honsha.json"), join(repository, "honsha.json"), "file");
  } catch {
    t.skip("this machine lets no link be made");
    return;
  }
  assert.equal(guardedRoot(repository), null);
  assert.equal(guardedRoot(worktree), null);
});
