import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { commitFile, isolateGit, mustGit, temporaryFolder, temporaryRepository } from "../lib/testing.ts";
import { verify } from "./verify.ts";

isolateGit();

const NO_PROFILE =
  /^Error: no honsha\.json at or above .+, up to the top of the repository or worktree that holds it: run `honsha init` first$/;

test("where no profile is found, it says where it looked, up to the top of the repository or worktree", () => {
  assert.throws(() => verify(temporaryFolder(), () => {}), NO_PROFILE);
  // A worktree of a branch without a profile, in a project's folder, is not that project.
  const repository = temporaryRepository();
  commitFile(repository, "README.md", "# A project\n");
  mustGit(repository, "branch", "backlog");
  commitFile(repository, "honsha.json", "{}\n");
  mustGit(repository, "worktree", "add", ".backlog", "backlog");
  assert.throws(() => verify(join(repository, ".backlog"), () => {}), NO_PROFILE);
});
