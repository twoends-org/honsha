import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { commitFile, isolateGit, mustGit, temporaryFolder, temporaryRepository } from "./testing.ts";
import { worktrees } from "./worktrees.ts";

isolateGit();

/** A folder by its one name: git writes a short name, as Windows gives a temporary folder, in full. */
const real = (folder: string): string => realpathSync.native(folder);

test("the worktrees are listed as git holds them: the main one first, each with its branch and its lock", () => {
  const repository = temporaryRepository();
  commitFile(repository, "a.txt", "one\n");
  const parent = temporaryFolder();
  const named = join(parent, "one with a space");
  const loose = join(parent, "two");
  mustGit(repository, "worktree", "add", "--quiet", "-b", "session", named);
  mustGit(repository, "worktree", "add", "--quiet", "--detach", loose);
  mustGit(repository, "worktree", "lock", "--reason", "kept\nfor a reason of two lines", loose);

  const listed = worktrees(repository);
  assert.deepEqual(
    listed?.map(({ branch, locked, main }) => ({ branch, locked, main })),
    [
      { branch: "refs/heads/main", locked: false, main: true },
      { branch: "refs/heads/session", locked: false, main: false },
      { branch: null, locked: true, main: false },
    ],
  );
  assert.deepEqual(
    listed?.slice(1).map((tree) => real(tree.folder)),
    [named, loose].map(real),
  );
  assert.equal(worktrees(temporaryFolder()), null);
});
