// What a scan meets on Windows alone, and the tests of one that asks the network: the container of the tests has none
// (`dev/linux.ts`), so they run on the machine, and in the pipeline.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { test } from "node:test";
import { mustGit } from "../../base/git.ts";
import { commitFile, isolateGit, madeUpToken, temporaryFolder, temporaryRepository } from "../../base/testing.ts";
import { scanPackages, scanSecrets } from "./scan.ts";
import { stage, withGitleaks, withOsv } from "./testing.ts";

isolateGit();

const asking = {
  get skip(): string | false {
    const outside = Object.values(networkInterfaces()).some((each) => each?.some(({ internal }) => !internal));
    return outside ? withOsv.skip : "no network is here";
  },
};

test("in a copy that holds nothing else, a file of dependencies that git holds and ignores is read", asking, () => {
  const repository = temporaryRepository();
  const lockfile = { name: "a", lockfileVersion: 3, packages: { "node_modules/ms": { version: "2.1.3" } } };
  commitFile(repository, "package-lock.json", JSON.stringify(lockfile));
  commitFile(repository, ".gitignore", "*.json\n");
  const { state, log } = scanPackages(repository, temporaryFolder());
  assert.equal(state, "clean");
  assert.match(readFileSync(log ?? "", "utf8"), /"name": "ms"/);
});

test(
  "a file that gitleaks passes over is read also under a name that git refuses here, but for a setting",
  withGitleaks,
  () => {
    const repository = temporaryRepository();
    stage(repository, "node_modules/a.", `token = "${madeUpToken()}"\n`);
    mustGit(repository, "-c", "core.protectNTFS=false", "commit", "--message", "Add it");
    assert.equal(scanSecrets(repository, temporaryFolder()).detail, "1 finding, by the rule `github-pat`");
  },
);
