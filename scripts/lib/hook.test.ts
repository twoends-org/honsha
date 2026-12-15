import assert from "node:assert/strict";
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { guardedRoot } from "./hook.ts";
import { commitFile, isolateGit, mustGit, temporaryFolder, temporaryRepository } from "./testing.ts";

isolateGit();

/** Where a path leads: git may name a folder in a form other than Node's, as by its long name on Windows. */
function real(path: string | null): string | null {
  return path === null ? null : realpathSync.native(path);
}

test("a project is guarded by its own profile, and a worktree without one by its repository's", () => {
  const repository = temporaryRepository();
  commitFile(repository, "README.md", "# A project\n");
  mustGit(repository, "branch", "backlog");
  commitFile(repository, "honsha.json", "{}\n");
  mkdirSync(join(repository, "src"));
  assert.equal(guardedRoot(join(repository, "src")), repository);
  mustGit(repository, "worktree", "add", ".backlog", "backlog");
  assert.equal(real(guardedRoot(join(repository, ".backlog"))), real(repository));
  // A worktree elsewhere shares the repository as much as one inside its folder.
  const elsewhere = join(temporaryFolder(), "backlog");
  mustGit(repository, "worktree", "add", "--detach", elsewhere, "backlog");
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

test("a worktree of a bare repository is not guarded by a profile beside the repository", () => {
  const source = temporaryRepository();
  commitFile(source, "a.txt", "a\n");
  const holder = temporaryFolder();
  writeFileSync(join(holder, "honsha.json"), "{}\n");
  const bare = join(holder, "repository.git");
  mustGit(holder, "clone", "--bare", source, bare);
  const worktree = join(temporaryFolder(), "main");
  mustGit(bare, "worktree", "add", worktree, "main");
  assert.equal(guardedRoot(worktree), null);
});
