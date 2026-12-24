// The two scans that the plugin's pipeline runs on every change: gitleaks reads the repository's history, the
// change's commits among them, for secrets, and OSV-Scanner the dependencies for a known vulnerability. A commit that
// does not come through the plugin's gates on a machine, as a pull request from a fork, is so read too. It ends with
// code 1 where either finds something, is missing or does not run to its end; a vulnerability that the person took,
// in the profile's `acceptedVulnerabilities`, is none. It belongs to the work on the plugin: no project that uses the
// plugin runs it, since each has a pipeline of its own.

import { settingsOf } from "../modules/security/settings.ts";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PLUGIN_ROOT } from "../base/paths.ts";
import { readProfile } from "../base/profile.ts";
import { runScans, scanLine, type ScanResult } from "../modules/security/scan.ts";
import type { AcceptedVulnerability } from "../modules/security/settings.ts";
import { holeSaid, readHoles, takenBy } from "../modules/security/vulnerabilities.ts";

/**
 * What stands between a change and its merge in what the scanners said, one line for each thing, and none where they
 * found nothing: a secret, a scanner that is missing or did not run to its end, and each dependency with a known
 * vulnerability that the profile does not take. `read` gives the text of a scan's report.
 */
export function scanProblems(
  scans: ScanResult[],
  accepted: AcceptedVulnerability[],
  read: (file: string) => string,
): string[] {
  return scans.flatMap((scan) => {
    if (scan.state === "clean" || scan.state === "nothing") return [];
    if (scan.what !== "dependencies" || scan.state !== "findings" || scan.log === null) return [scanLine(scan)];
    const holes = readHoles(read(scan.log), scan.log);
    // Findings that the report does not name cannot be held against the profile: the scan's own line says them.
    if (holes.length === 0) return [scanLine(scan)];
    return holes
      .filter((hole) => takenBy(hole, accepted) === undefined)
      .map(
        (hole) =>
          `${scan.what}, ${scan.scanner}: ${holeSaid(hole)}, and the profile's \`acceptedVulnerabilities\` does not take it`,
      );
  });
}

if (import.meta.main) {
  // What the scanners print stays out of the repository's folder: a runner's is checked for nothing left behind.
  const scans = runScans(PLUGIN_ROOT, mkdtempSync(join(tmpdir(), "honsha-scans-")));
  for (const scan of scans) process.stdout.write(`${scanLine(scan)}\n`);
  const { acceptedVulnerabilities } = settingsOf({ root: PLUGIN_ROOT, profile: readProfile(PLUGIN_ROOT) });
  const problems = scanProblems(scans, acceptedVulnerabilities, (file) => readFileSync(file, "utf8"));
  for (const problem of problems) process.stderr.write(`failed   ${problem}\n`);
  process.exitCode = problems.length === 0 ? 0 : 1;
}
