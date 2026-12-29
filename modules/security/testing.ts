// What the tests share of the scans: a scanner of their own in the place of OSV-Scanner's, the options of the tests that
// run a scanner itself, and a repository that the hook of the commits reads.

import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { joinedRepository } from "../../base/git-hooks-testing.ts";
import { ensureHook } from "../../base/git-hooks.ts";
import type { Line } from "../../base/report.ts";
import { commitFile, madeUpToken, skippedWithout } from "../../base/testing.ts";
import { type Scan, vulnerabilitiesGate } from "./change.ts";
import security from "./module.ts";
import { GITLEAKS, OSV } from "./tools.ts";

export const withGitleaks = skippedWithout(GITLEAKS);

export const withOsv = skippedWithout(OSV);

/** With the hook, a commit, and a secret in `settings.js`, which is not staged. */
export function scannedRepository(): { repository: string; token: string } {
  const repository = joinedRepository();
  assert.equal(ensureHook(repository, "pre-commit"), "placed");
  assert.equal(ensureHook(repository, "pre-commit"), "current");
  commitFile(repository, "first.txt", "one\n");
  const token = madeUpToken();
  writeFileSync(join(repository, "settings.js"), `export const token = "${token}";\n`);
  return { repository, token };
}

/** Changes the gate itself while `act` runs, so that every command that `act` calls takes this scan. */
export function scanningWith<Result>(scan: Scan, act: () => Result): Result {
  const gate = security.gates?.find(({ name }) => name === "vulnerabilities");
  assert.ok(gate !== undefined);
  const { run } = gate;
  gate.run = (project, change, changed) => vulnerabilitiesGate(project, change, changed, scan);
  try {
    return act();
  } finally {
    gate.run = run;
  }
}

/** As `scanningWith`, of what the module says in the review of the upkeep: no test asks a host. */
export function upkeepSaying<Result>(lines: Line[], act: () => Result): Result {
  const said = security.upkeep;
  security.upkeep = () => ({ project: lines, machine: [] });
  try {
    return act();
  } finally {
    security.upkeep = said;
  }
}
