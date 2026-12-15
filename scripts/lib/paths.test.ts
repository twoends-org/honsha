import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { findProjectRoot } from "./paths.ts";
import { commitFile, isolateGit, mustGit, temporaryFolder, temporaryRepository } from "./testing.ts";

isolateGit();

/** A project whose first commit holds no profile, on the branch `backlog`, and whose second, on main, holds one. */
function projectWithOlderBranch(): string {
  const repository = temporaryRepository();
  commitFile(repository, "README.md", "# A project\n");
  mustGit(repository, "branch", "backlog");
  commitFile(repository, "honsha.json", "{}\n");
  return repository;
}

test("a folder of a project, and one that does not exist yet in it, find the project's top", () => {
  const repository = projectWithOlderBranch();
  mkdirSync(join(repository, "src", "lib"), { recursive: true });
  assert.equal(findProjectRoot(join(repository, "src", "lib")), repository);
  assert.equal(findProjectRoot(join(repository, "src", "new", "deeper")), repository);
  assert.equal(findProjectRoot(repository), repository);
});

test("a folder in git's own folder is the project's, so that the edit guard can refuse it", () => {
  const repository = projectWithOlderBranch();
  assert.equal(findProjectRoot(join(repository, ".git", "hooks")), repository);
  assert.equal(findProjectRoot(join(repository, ".git")), repository);
});

test("a worktree inside a project's folder, on a branch that holds no profile, is no project", () => {
  const repository = projectWithOlderBranch();
  mustGit(repository, "worktree", "add", ".backlog", "backlog");
  mkdirSync(join(repository, ".backlog", "backlog"));
  assert.equal(findProjectRoot(join(repository, ".backlog", "backlog")), null);
  assert.equal(findProjectRoot(join(repository, ".backlog", "not-yet")), null);
  assert.equal(findProjectRoot(join(repository, ".backlog")), null);
});

test("a worktree inside a project's folder that holds a profile of its own is its own project", () => {
  const repository = projectWithOlderBranch();
  const worktree = join(repository, ".claude", "worktrees", "a-work");
  mustGit(repository, "worktree", "add", "-b", "work/0001-a-work", worktree);
  assert.equal(findProjectRoot(join(worktree, "src")), worktree);
});

test("a repository nested in a project's folder, which holds no profile, is no project", () => {
  const repository = projectWithOlderBranch();
  const nested = join(repository, "vendor", "other");
  mkdirSync(nested, { recursive: true });
  mustGit(nested, "init", "--initial-branch", "main");
  assert.equal(findProjectRoot(join(nested, "src")), null);
  assert.equal(findProjectRoot(join(repository, "vendor")), repository);
});

test("a folder in no repository finds the nearest profile at or above it, as before", () => {
  const folder = temporaryFolder();
  writeFileSync(join(folder, "honsha.json"), "{}\n");
  mkdirSync(join(folder, "a", "b"), { recursive: true });
  assert.equal(findProjectRoot(join(folder, "a", "b")), folder);
  assert.equal(findProjectRoot(temporaryFolder()), null);
});
