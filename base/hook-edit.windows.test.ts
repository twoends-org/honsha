import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { edit, project } from "./hook-edit-testing.ts";
import { byShare, isolateGit, temporaryRepository } from "./testing.ts";

isolateGit();

test("on the default branch an edit is refused with code 2 and the reason", () => {
  const repository = project();
  const refused = edit(repository, { file_path: join(repository, "src", "new.ts") });
  assert.equal(refused.status, 2);
  assert.match(refused.errors, /^honsha: No work is open: `main` is not a work's branch/);
});

test("a file that is named on another host is not looked for, and is not the project's", (t) => {
  const repository = project();
  const shared = byShare(join(repository, "honsha.json"));
  if (shared === null) return t.skip("this machine shares no drive");
  assert.deepEqual(edit(repository, { file_path: shared }), { status: 0, errors: "" });
});

test("a worktree on another host is not looked for", (t) => {
  const repository = temporaryRepository();
  const worktree = join(project(), ".git");
  const shared = byShare(worktree);
  if (shared === null) return t.skip("this machine shares no drive");
  const kept = join(repository, ".git", "worktrees", "a");
  mkdirSync(kept, { recursive: true });
  const inGit = { file_path: join(repository, ".git", "config") };
  writeFileSync(join(kept, "gitdir"), `${shared}\n`);
  assert.deepEqual(edit(repository, inGit), { status: 0, errors: "" });
  // The same folder by its drive is found, so the test would see it.
  writeFileSync(join(kept, "gitdir"), `${worktree}\n`);
  assert.equal(edit(repository, inGit).status, 2);
});
