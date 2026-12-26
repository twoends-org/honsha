import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { projectAt } from "../../base/project.ts";
import { isolateGit, joinedProject } from "../../base/testing.ts";
import { upkeepOfDependencies } from "./project.ts";
import type { ScanResult } from "./scan.ts";

isolateGit();

/** A vulnerability of a package as the scanner reports it: corrected in no version, unless its entry says one. */
const holed = (name: string, id: string, vulnerabilities: object[] = []): object => ({
  package: { name, version: "1.0.0", ecosystem: "npm" },
  groups: [{ ids: [id], aliases: [id], max_severity: "7.2" }],
  vulnerabilities,
});

/** What the review of the upkeep says where the scan ends so. */
function said(state: ScanResult["state"], packages: object[] = [], profile: object = {}): string[] {
  return upkeepOfDependencies(projectAt(joinedProject(profile)), (_, folder) => {
    mkdirSync(folder, { recursive: true });
    const log = join(folder, "osv-scanner.json");
    writeFileSync(log, JSON.stringify({ results: [{ packages }] }));
    return { what: "dependencies", scanner: "osv-scanner", state, detail: "why", log };
  });
}

test("the review of the upkeep names each known vulnerability that the person did not take, and a scan that did not run", () => {
  // A program outside the plugin reads this: `docs/project/architecture.md` names it.
  const packages = [holed("ip", "GHSA-1"), holed("tar", "GHSA-2")];
  assert.deepEqual(said("findings", packages), [
    "hole     ip 1.0.0, GHSA-1 (high): no version corrects it",
    "hole     tar 1.0.0, GHSA-2 (high): no version corrects it",
  ]);
  const taken = { acceptedVulnerabilities: [{ id: "GHSA-1", package: "ip", accepted: "It is never called." }] };
  assert.deepEqual(said("findings", packages, taken), ["hole     tar 1.0.0, GHSA-2 (high): no version corrects it"]);
  const none = [
    "ok       no dependency has a known vulnerability, but those that the person took and no version corrects",
  ];
  assert.deepEqual(said("findings", packages.slice(0, 1), taken), none);
  assert.deepEqual(said("nothing"), none);
  assert.deepEqual(said("clean"), none);
  assert.deepEqual(said("missing"), ["hole     dependencies: why"]);
  assert.match(said("failed")[0] ?? "", /^hole {5}dependencies, osv-scanner: it did not run to its end/);
  assert.deepEqual(said("findings"), ["hole     dependencies, osv-scanner: why"]);
});

test("the review of the upkeep names a vulnerability that the person took once a version corrects it, or it is gone", () => {
  // A program outside the plugin reads this: `docs/project/architecture.md` names it.
  const taken = { acceptedVulnerabilities: [{ id: "GHSA-1", package: "ip", accepted: "It is never called." }] };
  const events = [{ introduced: "0" }, { fixed: "1.0.1" }];
  const affected = [{ package: { name: "ip", ecosystem: "npm" }, ranges: [{ type: "SEMVER", events }] }];
  assert.deepEqual(said("findings", [holed("ip", "GHSA-1", [{ id: "GHSA-1", affected }])], taken), [
    "hole     ip 1.0.0, GHSA-1 (high): corrected in 1.0.1. The person: It is never called.",
  ]);
  assert.deepEqual(said("clean", [], taken), [
    "hole     GHSA-1 in ip: the scan does not find it any more, and its entry can leave the profile. The person: It is never called.",
  ]);
});
