import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { edit, project } from "./hook-edit-testing.ts";
import { byShare, isolateGit } from "./testing.ts";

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
