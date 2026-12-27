// What the tests share of the scans: a scanner of their own in the place of OSV-Scanner's, and the options of the
// tests that run a scanner itself.

import assert from "node:assert/strict";
import { skippedWithout } from "../../base/testing.ts";
import { type Scan, vulnerabilitiesGate } from "./change.ts";
import security from "./module.ts";
import { GITLEAKS, OSV } from "./tools.ts";

export const withGitleaks = skippedWithout(GITLEAKS);

export const withOsv = skippedWithout(OSV);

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
