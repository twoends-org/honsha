// What the assessor of the whole project's security is given beside what every assessment gives, and what the review of
// the upkeep says of the project's vulnerabilities.

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hostOf } from "../../base/host.ts";
import type { Asking, CodeAlert, Host, Measured, Missed, NotOn, Warning } from "../../base/module.ts";
import type { Project } from "../../base/project.ts";
import type { Fact, Line } from "../../base/report.ts";
import { asData, oneLine, shownName } from "../../base/text.ts";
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

const FILES_SHOWN = 40;

/** Null where no scan read the dependencies. */
function holesOf(scans: ScanResult[]): Hole[] | null {
  const scan = scans.find((each) => each.what === "dependencies");
  if (scan === undefined || scan.state === "missing" || scan.state === "failed") return null;
  return scan.state === "findings" && scan.log !== null ? readHoles(readFileSync(scan.log, "utf8"), scan.log) : [];
}

/** `found` is null where it is not known: `why` says it, and `stands` is as of `Missed`. */
type Heard<Found> = { by: string } & ({ found: Found } | { found: null; why: string; stands: boolean });

const isMissed = (said: object): said is Missed => "refused" in said || "unknown" in said;

/** Null where the project has no host. */
function heardOf<Found extends Warning[] | CodeAlert[] | NotOn>(
  { root, profile }: Project,
  hostFor: typeof hostOf,
  nameOf: (host: Host) => string,
  ask: (asking: Asking) => Found | Missed,
): Heard<Found> | null {
  const host = hostFor(profile);
  if (host === null && profile.provider === "none") return null;
  if (host === null)
    return { by: "the repository's host", found: null, why: "the plugin does not know it", stands: true };
  const by = `${host.label} (${nameOf(host)})`;
  const said = ask(host.asked(root));
  if (!isMissed(said)) return { by, found: said };
  if ("refused" in said) return { by, found: null, why: said.refused, stands: true };
  return { by, found: null, why: said.unknown, stands: said.stands === true || said.shownTo !== undefined };
}

const lineSaid = (text: string, facts: Omit<Fact, "line"> & { about: string }): Line => ({
  line: `hole     ${oneLine(text)}`,
  ...facts,
});

/** Other programs read these keys: `docs/programs.md` names them. */
const factsOf = ({ package: name, names, gravity }: Hole) => ({
  about: "hole",
  package: oneLine(name),
  vulnerability: oneLine(names[0] ?? ""),
  severity: gravity,
});

/**
 * A vulnerability is found, and corrected, in a project that nobody changes too, so the dependencies are read again. Of
 * those that the person took it says only one that a version corrects now, or that is gone.
 */
export function upkeepOfDependencies(project: Project, scan = scanDependencies, hostFor = hostOf): Line[] {
  const folder = mkdtempSync(join(tmpdir(), "honsha-upkeep-"));
  try {
    const found = scan(project.root, folder);
    const read = holesOf([found]);
    // A scan that found something and names no vulnerability counts as one that read nothing.
    const scanned = found.state === "findings" && read?.length === 0 ? null : read;
    const warned = heardOf(
      project,
      hostFor,
      ({ warnings }) => warnings,
      (asking) => asking.vulnerabilities(),
    );
    const holes = warned === null ? (scanned ?? []) : togetherWith(scanned, warned.found, warned.by);
    const { acceptedVulnerabilities } = settingsOf(project);
    const taken = acceptedVulnerabilities.filter((entry) => {
      const still = holes.filter((hole) => takenBy(hole, [entry]) !== undefined);
      // A scan that read nothing does not say that one is gone.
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
    const both = (warned?.found ?? null) === null ? looked : `${looked}, and ${warned?.by} on the default branch`;
    const clean: Line = { line: `ok       ${none}: ${both}`, about: "scan" };
    const unheard: Line[] =
      warned === null || warned.found !== null
        ? []
        : [
            {
              line: `unknown  ${oneLine(`what ${warned.by} warns of in the dependencies: ${warned.why}`)}`,
              about: "host",
              stands: warned.stands,
            },
          ];
    return [...(said.length === 0 ? [clean] : said), ...unheard];
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

const alertSaid = (by: string, { number, rule, title, gravity, file, line }: CodeAlert): Line => ({
  line: `finding  ${oneLine(`${by}, alert ${number} (${gravity ?? "not of security"}): ${asData(title)} (${asData(rule)}), at ${asData(shownName(file))}:${line}`)}`,
  about: "alert",
  number: String(number),
  severity: gravity ?? "none",
});

/** Other programs read these keys: `docs/programs.md` names them. */
const codeSaid = (line: string, facts: { stands: boolean; scanned: boolean }): Line => ({
  line,
  about: "code",
  ...facts,
});

/**
 * The open alerts of the host's scan of the code. Each is a `finding` and no `hole`: nobody but who works on the
 * repository sees it before it is closed.
 */
export function upkeepOfCode(project: Project, hostFor = hostOf): Line[] {
  const heard = heardOf(
    project,
    hostFor,
    ({ scan }) => scan,
    (asking) => asking.codeAlerts(),
  );
  const unscanned = { stands: false, scanned: false };
  if (heard === null)
    return [codeSaid("ok       the project names no host, whose scan would read its code", unscanned)];
  const { by, found } = heard;
  if (found === null) {
    const why = oneLine(`what ${by} finds in the code: ${heard.why}`);
    return [codeSaid(`unknown  ${why}`, { stands: heard.stands, scanned: false })];
  }
  if ("off" in found) {
    const why = "the host sells it there, so nothing asks for it";
    return [codeSaid(`ok       ${by} is not on in this repository, which is private: ${why}`, unscanned)];
  }
  if (found.length === 0) {
    const none = `ok       ${by} has no open alert on the code of the default branch`;
    return [codeSaid(none, { stands: false, scanned: true })];
  }
  return found.map((alert) => alertSaid(by, alert));
}

/** Both parts are heard by one asking, which asks the host nothing twice. */
export function upkeepOfSecurity(project: Project, scan = scanDependencies, hostFor = hostOf): Line[] {
  const host = hostFor(project.profile);
  let asking: Asking | undefined;
  const once = host === null ? null : { ...host, asked: (root: string) => (asking ??= host.asked(root)) };
  return [...upkeepOfDependencies(project, scan, () => once), ...upkeepOfCode(project, () => once)];
}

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
            ...taken.map((text) => `- ${text}`),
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
