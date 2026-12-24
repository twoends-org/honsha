// What the assessment of the whole project's security gives its assessor, beside what every assessment does: what the
// scanners said, how the vulnerabilities that the person took stand, and the files that a path marks as sensitive.

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Measured } from "../../base/module.ts";
import type { Project } from "../../base/project.ts";
import { linesOf } from "../../base/text.ts";
import { sensitiveReasons } from "./paths.ts";
import { missingScanner, runScans, scanDependencies, scanLine, type ScanResult } from "./scan.ts";
import { settingsOf } from "./settings.ts";
import { acceptedSaid, type Hole, holeSaid, readHoles, takenBy } from "./vulnerabilities.ts";

/** How many files of one reason the pack names. */
const FILES_SHOWN = 40;

/** What the scan of all the dependencies found, or null where it did not read them. */
function holesOf(scans: ScanResult[]): Hole[] | null {
  const scan = scans.find((each) => each.what === "dependencies");
  if (scan === undefined || scan.state === "missing" || scan.state === "failed") return null;
  return scan.state === "findings" && scan.log !== null ? readHoles(readFileSync(scan.log, "utf8"), scan.log) : [];
}

/**
 * What the dependencies ask for today, for the review of the upkeep: a vulnerability is found, and corrected, in a
 * project that nobody changes too. It names each that the person did not take, and of those that they took each that a
 * version corrects now or that is gone. It writes nothing in the project, nor keeps what the scanner printed.
 */
export function upkeepOfDependencies(project: Project, scan = scanDependencies): string[] {
  const folder = mkdtempSync(join(tmpdir(), "honsha-upkeep-"));
  try {
    const found = scan(project.root, folder);
    const holes = holesOf([found]);
    // A scan that found something and names no vulnerability says nothing that can be told apart.
    if (holes === null || (found.state === "findings" && holes.length === 0))
      return [`hole     ${scanLine({ ...found, log: null })}`];
    const { acceptedVulnerabilities } = settingsOf(project);
    const taken = acceptedVulnerabilities.filter((entry) => {
      const still = holes.filter((hole) => takenBy(hole, [entry]) !== undefined);
      return still.length === 0 || still.some(({ corrected }) => corrected.length > 0);
    });
    return linesOf(
      "hole",
      [
        ...holes.filter((hole) => takenBy(hole, acceptedVulnerabilities) === undefined).map(holeSaid),
        ...acceptedSaid(taken, holes),
      ],
      "no dependency has a known vulnerability, but those that the person took and no version corrects",
    );
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** Runs the scanners over the whole project. */
export function scansOf(project: Project, folder: string): Measured {
  const scans = runScans(project.root, folder);
  const taken = acceptedSaid(settingsOf(project).acceptedVulnerabilities, holesOf(scans));
  return {
    // The report says how a scan ended, and not where this machine keeps what it printed.
    said: scans.map((scan) => scanLine({ ...scan, log: null })),
    pack: [
      "## Scans",
      "",
      'What the scanners said of this commit. A scan that is missing or failed read nothing: say so under "Not read".',
      "",
      ...scans.map((scan) => `- ${scanLine(scan)}`),
      "",
      ...(taken.length > 0
        ? [
            "## Vulnerable dependencies that the person took",
            "",
            "From the profile's `acceptedVulnerabilities`, as each stands against the scan of the dependencies.",
            "",
            ...taken.map((line) => `- ${line}`),
            "",
          ]
        : []),
    ],
    tell: missingScanner(scans),
  };
}

export function packOf(project: Project, tracked: string[]): string[] {
  const sensitive = sensitiveReasons(tracked, settingsOf(project).sensitivePaths, FILES_SHOWN);
  return [
    "## Files that their path marks as sensitive",
    "",
    ...(sensitive.length > 0
      ? sensitive.map((line) => `- ${line}`)
      : ["None by their path: read the code to find where the project is sensitive."]),
    "",
  ];
}
