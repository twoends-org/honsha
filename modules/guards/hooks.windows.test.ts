import assert from "node:assert/strict";
import { test } from "node:test";
import { guardedClone } from "../../base/git-hooks-testing.ts";
import { mustGit, tryGit } from "../../base/git.ts";
import { commitFile, isolateGit } from "../../base/testing.ts";

isolateGit();

test("a later push to the default branch is refused", () => {
  const clone = guardedClone();
  mustGit(clone, "push", "origin", "main");
  commitFile(clone, "second.txt", "two\n");
  const push = tryGit(clone, "push", "origin", "main");
  assert.equal(push.ok, false);
  assert.match(push.output, /a push to `main` is refused/);
});
