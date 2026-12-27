// What the assessment of the whole project's security gives its assessor, beside what every assessment does: what the
// scanners said, how the vulnerabilities that the person took stand, and the files that a path marks as sensitive.

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hostOf } from "../../base/host.ts";
import type { Measured, Warning } from "../../base/module.ts";
import type { Project } from "../../base/project.ts";
import type { Fact, Line } from "../../base/report.ts";
import { oneLine } from "../../base/text.ts";
import { sensitiveReasons } from "./paths.ts";
import { missingScanner, runScans, scanDependencies, scanLine, type ScanResult } from "./scan.ts";
import { settingsOf } from "./settings.ts";
import {
  acceptedSaid,
  acceptedStand,
  type Hole,
  holeSaid,
  readHoles,
  takenBy,
  togetherWith,
} from "./vulnerabilities.ts";

/** How many files of one reason the pack names. */
const FILES_SHOWN = 40;

/** What the scan of all the dependencies found, or null where it did not read them. */
function holesOf(scans: ScanResult[]): Hole[] | null {
  const scan = scans.find((each) => each.what === "dependencies");
  if (scan === undefined || scan.state === "missing" || scan.state === "failed") return null;
  return scan.state === "findings" && scan.log !== null ? readHoles(readFileSync(scan.log, "utf8"), scan.log) : [];
}

/**
 * The host's name, what it warns of, null where that is not known, and then why, in a line: it `stands` where the
 * host's answer says that it stays so until somebody changes something, or the plugin does not know the host. Null where there is no host.
 */
function warnedOf(
  { root, profile }: Project,
  hostFor: typeof hostOf,
): { by: string; warnings: Warning[] | null; unknown: Line[] } | null {
  const host = hostFor(profile);
  if (host === null && profile.provider === "none") return null;
  const by = host === null ? "the repository's host" : `${host.label} (${host.warnings})`;
  const why = (text: string, stands: boolean): Line => ({
    line: `unknown  ${oneLine(`what ${by} warns of in the dependencies: ${text}`)}`,
    about: "host",
    stands,
  });
  if (host === null) return { by, warnings: null, unknown: [why("the plugin does not know it", true)] };
  const said = host.asked(root).vulnerabilities();
  if (Array.isArray(said)) return { by, warnings: said, unknown: [] };
  if ("refused" in said) return { by, warnings: null, unknown: [why(said.refused, true)] };
  return { by, warnings: null, unknown: [why(said.unknown, said.stands === true || said.shownTo !== undefined)] };
}

const lineSaid = (text: string, facts: Omit<Fact, "line"> & { about: string }): Line => ({
  line: `hole     ${oneLine(text)}`,
  ...facts,
});

/** What another program is to know of a vulnerability: what it is told from another by, and how grave it is. */
const factsOf = ({ package: name, names, gravity }: Hole) => ({
  about: "hole",
  package: oneLine(name),
  vulnerability: oneLine(names[0] ?? ""),
  severity: gravity,
});

/**
 * What the dependencies ask for today, for the review of the upkeep: a vulnerability is found, and corrected, in a
 * project that nobody changes too. It is looked for by the scan of the folder and by the host, which reads the default
 * branch, and what both saw is one line. It names each that the person did not take, and of those that they took each
 * that a version corrects now or that is gone. It writes nothing in the project, nor keeps what the scanner printed.
 */
export function upkeepOfDependencies(project: Project, scan = scanDependencies, hostFor = hostOf): Line[] {
  const folder = mkdtempSync(join(tmpdir(), "honsha-upkeep-"));
  try {
    const found = scan(project.root, folder);
    const read = holesOf([found]);
    // A scan that found something and names no vulnerability says nothing that can be told apart.
    const scanned = found.state === "findings" && read?.length === 0 ? null : read;
    const warned = warnedOf(project, hostFor);
    const holes = warned === null ? (scanned ?? []) : togetherWith(scanned, warned.warnings, warned.by);
    const { acceptedVulnerabilities } = settingsOf(project);
    const taken = acceptedVulnerabilities.filter((entry) => {
      const still = holes.filter((hole) => takenBy(hole, [entry]) !== undefined);
      // That one is gone, a scan that read nothing does not say.
      return still.length === 0 ? scanned !== null : still.some(({ corrected }) => corrected.length > 0);
    });
    const said = [
      ...(scanned === null ? [lineSaid(scanLine({ ...found, log: null }), { about: "scan" })] : []),
      ...holes
        .filter((hole) => takenBy(hole, acceptedVulnerabilities) === undefined)
        .map((hole) => lineSaid(holeSaid(hole), factsOf(hole))),
      ...acceptedStand(taken, holes).map(({ text, entry, hole }) =>
        lineSaid(
          text,
          hole === null ? { about: "gone", package: entry.package, vulnerability: entry.id } : factsOf(hole),
        ),
      ),
    ];
    const none = "no dependency has a known vulnerability, but those that the person took and no version corrects";
    const looked = "osv-scanner looked in this folder";
    const both = (warned?.warnings ?? null) === null ? looked : `${looked}, and ${warned?.by} on the default branch`;
    const clean: Line = { line: `ok       ${none}: ${both}`, about: "scan" };
    return [...(said.length === 0 ? [clean] : said), ...(warned?.unknown ?? [])];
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
