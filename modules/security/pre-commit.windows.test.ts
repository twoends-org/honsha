// Where git names the index that it makes a commit from: on Windows by a path with a drive, elsewhere by one that opens
// with a slash, or from the repository's top.

import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ensureHook } from "../../base/git-hooks.ts";
import { mustGit, tryGit } from "../../base/git.ts";
import { commitFile, isolateGit, temporaryFolder } from "../../base/testing.ts";
import { scannedRepository, withGitleaks } from "./testing.ts";

isolateGit();

test(
  "a secret is refused whichever index git makes the commit from, in a linked worktree and in a submodule too",
  withGitleaks,
  () => {
    const { repository, token } = scannedRepository();
    commitFile(repository, "honsha.json", "{}\n");
    const worktree = join(temporaryFolder(), "side");
    mustGit(repository, "worktree", "add", "--quiet", "-b", "side", worktree);
    const holder = scannedRepository().repository;
    mustGit(holder, "-c", "protocol.file.allow=always", "submodule", "add", "--quiet", repository, "inner");
    const submodule = join(holder, "inner");
    assert.equal(ensureHook(submodule, "pre-commit"), "placed");
    for (const folder of [repository, worktree, submodule]) {
      writeFileSync(join(folder, "first.txt"), `export const token = "${token}";\n`);
      const refused = (...which: string[]): void => {
        const { output } = tryGit(folder, "commit", "--message", "feat: change the text", ...which);
        assert.match(output, /honsha: gitleaks found a secret in what this commit would add/, `${folder} ${which}`);
      };
      refused("--all");
      refused("first.txt");
      mustGit(folder, "add", "first.txt");
      refused();
    }
  },
);
