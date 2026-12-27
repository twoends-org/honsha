// What the tests of the worktrees share: a repository with one, and what git lists of it.

import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { mustGit } from "./git.ts";
import { commitFile, temporaryFolder, temporaryRepository } from "./testing.ts";
import { type Worktree, worktrees } from "./worktrees.ts";

/** Windows gives a temporary folder by a short name, which git writes in full. */
export const real = (folder: string): string => realpathSync.native(folder);

export function withWorktree(branch = "session"): { repository: string; tree: string } {
  const repository = temporaryRepository();
  commitFile(repository, ".gitignore", "node_modules/\n");
  const tree = join(temporaryFolder(), "tree");
  mustGit(repository, "worktree", "add", "--quiet", "-b", branch, tree);
  return { repository, tree };
}

export function listed(repository: string, folder: string): Worktree {
  const found = worktrees(repository)?.find((tree) => !tree.main && real(tree.folder) === real(folder));
  assert.ok(found, `git lists no worktree at ${folder}`);
  return found;
}

export const registered = (repository: string): number => worktrees(repository)?.length ?? 0;
