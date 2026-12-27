// Reads the repository's history for secrets and its dependencies for known vulnerabilities, in the plugin's pipeline:
// a commit from a fork came through none of the gates of a machine. Ends with code 1 where a scan finds something, is
// missing or does not run to its end; a vulnerability in the profile's `acceptedVulnerabilities` does not count.

import { settingsOf } from "../modules/security/settings.ts";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PLUGIN_ROOT } from "../base/paths.ts";
import { readProfile } from "../base/profile.ts";
import { runScans, scanLine, type ScanResult } from "../modules/security/scan.ts";
import type { AcceptedVulnerability } from "../modules/security/settings.ts";
import { holeSaid, readHoles, takenBy } from "../modules/security/vulnerabilities.ts";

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
  // What the scanners print stays out of the repository's folder, which `pnpm check` reads after them.
  const scans = runScans(PLUGIN_ROOT, mkdtempSync(join(tmpdir(), "honsha-scans-")));
  for (const scan of scans) process.stdout.write(`${scanLine(scan)}\n`);
  const { acceptedVulnerabilities } = settingsOf({ profile: readProfile(PLUGIN_ROOT) });
  const problems = scanProblems(scans, acceptedVulnerabilities, (file) => readFileSync(file, "utf8"));
  for (const problem of problems) process.stderr.write(`failed   ${problem}\n`);
  process.exitCode = problems.length === 0 ? 0 : 1;
}
