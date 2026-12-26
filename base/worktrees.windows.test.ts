import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { mustGit } from "./git.ts";
import { isolateGit, temporaryFolder } from "./testing.ts";
import { listed, registered, withWorktree } from "./worktrees-testing.ts";
import { removeWorktree } from "./worktrees.ts";

isolateGit();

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

test("a worktree that holds the folder that runs, or another worktree, stays", () => {
  const { repository, tree } = withWorktree();
  const inner = join(tree, "node_modules", "inner");
  mustGit(repository, "worktree", "add", "--quiet", "-b", "inner", inner);
  assert.match(removeWorktree(repository, listed(repository, tree)) ?? "", /holds another worktree/);
  assert.match(removeWorktree(inner, listed(repository, tree)) ?? "", /holds the folder that runs the command/);
  assert.ok(existsSync(join(inner, ".gitignore")));
  assert.equal(registered(repository), 3);
});

test(
  "on Windows the folder that runs is known in letters of any case",
  { skip: process.platform !== "win32" && "elsewhere two cases are two folders" },
  () => {
    const { repository, tree } = withWorktree();
    assert.match(
      removeWorktree(tree.toUpperCase(), listed(repository, tree)) ?? "",
      /holds the folder that runs the command/,
    );
    assert.ok(existsSync(join(tree, ".gitignore")));
  },
);
