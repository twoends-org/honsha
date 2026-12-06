// The security assessment of a whole project: the pack that its assessor reads, the assessor's answer, the report that
// is committed, and how old the last one is. A change is read for security by its review; this reads what no change
// brought in, or what many changes made together. Everything here works on text alone.

import { asSection } from "./cards.ts";
import { countFindings, findingsLine, reportText, withoutRoot, type Severity } from "./review.ts";
import { scanLine, type ScanResult } from "./scan.ts";

/** Where a project keeps the report of its last assessment, from its root. Git keeps the ones before. */
export const REPORT_FILE = "docs/security/assessment.md";

/** The slug of the work that an assessment is. */
export const ASSESSMENT_SLUG = "security-assessment";

const two = (part: number): string => String(part).padStart(2, "0");

/** The day as `2026-12-06`, on this machine's clock. */
export function dayOf(now: Date): string {
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

export interface LastAssessment {
  /** The day it was made, as `2026-12-06`. */
  date: string;
  commit: string;
  /** The work that made it, or null where the report does not say. */
  work: string | null;
  /** Whether the report holds its findings, or is the summary that a public repository commits. */
  whole: boolean;
}

/** What a report says of itself in its first lines, or null for a text that is no report. */
export function lastAssessment(report: string): LastAssessment | null {
  const date = /^- Assessed: (\d{4}-\d{2}-\d{2})\s*$/m.exec(report)?.[1];
  const commit = /^- Commit: ([0-9a-f]{7,40})\s*$/m.exec(report)?.[1];
  if (date === undefined || commit === undefined) return null;
  const work = /^- Work: (\S+)\s*$/m.exec(report)?.[1] ?? null;
  return { date, commit, work, whole: /^## Findings\s*$/m.test(report) };
}

/** Where the whole report of an assessment is kept on the machine that made it, inside the plugin's folder in git's own. */
export function keptReport(work: string): string {
  return `security/${work}/report.md`;
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

const STARTS = "tell the person, who starts one with `/honsha:security-assessment`";

/**
 * The line of the start context that says an assessment is due, or none while the last one is current. `report` is
 * the text of the project's report, or null where it has none; `days` is how long one stays current.
 */
export function assessmentLine(report: string | null, today: string, days: number): string[] {
  const last = report === null ? null : lastAssessment(report);
  if (last === null) return [`- The project's security was never assessed: ${STARTS}.`];
  const age = daysBetween(last.date, today);
  if (age < days) return [];
  return [`- The last security assessment is ${age} days old, and one stays current for ${days}: ${STARTS}.`];
}

export interface AssessmentPack {
  work: string;
  head: string;
  defaultBranch: string;
  /** The language of the project's documents, which the report is one of. */
  language: string;
  /** The files that git tracks, from the root. */
  tracked: string[];
  scans: ScanResult[];
  /** The files that a path marks as sensitive, one line for each reason. */
  sensitive: string[];
  /**
   * The last assessment, with the path where its whole report can be read here, or null as that path where the
   * report was not committed whole and this machine does not hold it.
   */
  last: (LastAssessment & { readAt: string | null }) | null;
  /** The texts of the cards that the project is held against. */
  cards: string[];
}

/** The most folders that the pack counts files of: the rest is one line. */
const FOLDERS_SHOWN = 25;

/** How the tracked files spread over the folders of the root: `src/ (120)`, and the root's own files as `. (7)`. */
export function folderCounts(tracked: string[]): string[] {
  const counts = new Map<string, number>();
  for (const file of tracked) {
    const folder = file.includes("/") ? `${file.slice(0, file.indexOf("/"))}/` : ".";
    counts.set(folder, (counts.get(folder) ?? 0) + 1);
  }
  const lines = [...counts]
    .toSorted(([one, some], [other, others]) => others - some || one.localeCompare(other))
    .map(([folder, count]) => `- \`${folder}\` (${count})`);
  if (lines.length <= FOLDERS_SHOWN) return lines;
  return [...lines.slice(0, FOLDERS_SHOWN), `- and ${lines.length - FOLDERS_SHOWN} folders more`];
}

function lastLine(last: AssessmentPack["last"]): string {
  if (last === null) return "- The last assessment: none, this is the first";
  const made = `made on ${last.date} on commit ${last.commit}`;
  if (last.readAt !== null) return `- The last assessment: \`${last.readAt}\`, ${made}`;
  return `- The last assessment: ${made}. Its findings were not committed and are not on this machine: there is no report to read, and no "Since the last assessment" to write`;
}

/** The one file that the assessor starts from. */
export function renderAssessmentPack(input: AssessmentPack): string {
  return [
    `# Assessment pack: ${input.work}`,
    "",
    `- Commit: ${input.head}, the tip of \`${input.defaultBranch}\` when the assessment began`,
    `- The repository: ${input.tracked.length} tracked files`,
    "- The project's own rules and shape: `docs/project/`",
    lastLine(input.last),
    `- The language of the report's text: \`${input.language}\`. Its headings and the words in square brackets stay as the form gives them.`,
    "",
    "## Scans",
    "",
    'What the scanners said of this commit. A scan that is missing or failed read nothing: say so under "Not read".',
    "",
    ...input.scans.map((scan) => `- ${scanLine(scan)}`),
    "",
    "## Files by folder",
    "",
    ...folderCounts(input.tracked),
    "",
    "## Files that their path marks as sensitive",
    "",
    ...(input.sensitive.length > 0
      ? input.sensitive.map((line) => `- ${line}`)
      : ["None by their path: read the code to find where the project is sensitive."]),
    "",
    ...input.cards.flatMap((card) => [asSection(card, "Card: "), ""]),
  ].join("\n");
}

export interface Assessment {
  /** The commit that the assessor says it read, as it wrote it. */
  commit: string;
  findings: Record<Severity, number>;
  /** The answer without its first line: the sections of the report. */
  body: string;
}

const NEEDED = ["Summary", "Findings", "Weak points", "Not read"];

/** Reads an assessor's answer. Its first line names the commit; its sections are the form's. */
export function parseAssessment(answer: string): Assessment {
  const text = reportText(answer);
  const [first = "", ...rest] = text.split("\n");
  const commit = /^`?assessment ([0-9a-f]{7,40})`?$/.exec(first.trim())?.[1];
  if (commit === undefined) {
    throw new Error(
      `an assessment opens with \`assessment <commit>\`, and this one opens with "${first.slice(0, 80)}": record the assessor's answer whole and unchanged, or start the assessor again with the pack's path alone`,
    );
  }
  const body = rest.join("\n").trim();
  const missing = NEEDED.filter((heading) => !new RegExp(`^## ${heading}\\s*$`, "im").test(body));
  if (missing.length > 0) {
    throw new Error(
      `the assessment lacks ${missing.map((heading) => `"## ${heading}"`).join(", ")}: record the assessor's answer whole and unchanged, or start the assessor again with the pack's path alone`,
    );
  }
  return { commit, findings: countFindings(body).findings, body };
}

export interface ReportInput {
  /** The day, as `2026-12-06`. */
  date: string;
  /** The commit that was assessed, whole. */
  commit: string;
  work: string;
  assessment: Assessment;
  scans: ScanResult[];
  /** The repository's folder, which the assessor may have written before a path. */
  root: string;
  /** False for the summary that a public repository commits: the same first lines and scans, without the findings. */
  whole: boolean;
}

/**
 * The report of an assessment: what was assessed and when, what the scanners said, and the assessor's own sections.
 * A repository that anyone can read commits it without those sections, which stay on the machine.
 */
export function renderReport({ date, commit, work, assessment, scans, root, whole }: ReportInput): string {
  const found = findingsLine(assessment.findings);
  const sections = whole
    ? withoutRoot(assessment.body, root)
    : [
        "## Findings not committed",
        "",
        "Anyone can read this repository (`public` in `honsha.json`), so what was found is not written here. The whole",
        `report is on the machine that made the assessment, in the plugin's folder inside git's own: \`${keptReport(work)}\`.`,
      ].join("\n");
  return [
    "# Security assessment",
    "",
    `- Assessed: ${date}`,
    `- Commit: ${commit}`,
    `- Work: ${work}`,
    `- Findings: ${found === "" ? "none" : found.trim().slice(1, -1)}`,
    "",
    "## Scans",
    "",
    ...scans.map((scan) => `- ${scanLine({ ...scan, log: null })}`),
    "",
    sections,
    "",
  ].join("\n");
}
