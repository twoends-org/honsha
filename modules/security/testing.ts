// What the tests share of the scans: a scanner of their own in the place of OSV-Scanner's, and the options of the
// tests that run a scanner itself.

import assert from "node:assert/strict";
import { skippedWithout } from "../../base/testing.ts";
import { type Scan, vulnerabilitiesGate } from "./change.ts";
import security from "./module.ts";
import { GITLEAKS, OSV } from "./tools.ts";

/** For the tests that run gitleaks itself: they are skipped on a machine that does not have it. */
export const withGitleaks = skippedWithout(GITLEAKS);

/** For the tests that run OSV-Scanner itself: they are skipped on a machine that does not have it. */
export const withOsv = skippedWithout(OSV);

/** Runs `act` with this scan in the gate that reads a change's dependencies, in every command that it calls. */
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
