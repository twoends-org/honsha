// The assessment of a whole project, for its security or for the quality of its code: the pack that an assessor reads,
// the assessor's answer, the report that is committed, and how old the last one is. A change is read by its review;
// an assessment reads what no change brought in, or what many changes made together. Everything here works on text
// alone.

import { asSection } from "./cards.ts";
import { countFindings, findingsLine, reportText, withoutRoot, type Severity } from "./review.ts";
import { scanLine, type ScanResult } from "./scan.ts";

export const KINDS = ["security", "quality"] as const;
export type Kind = (typeof KINDS)[number];

export function isKind(value: string): value is Kind {
  return (KINDS as readonly string[]).includes(value);
}

interface KindFacts {
  /** The title of the report. */
  title: string;
  /** Where a project keeps the report of its last assessment, from its root. Git keeps the ones before. */
  report: string;
  /** The agent that makes it, among the plugin's. */
  agent: string;
  /** What is assessed, as the end of "assess …". */
  what: string;
  /** The sections that an answer must hold. */
  needed: string[];
}

export const KIND: Record<Kind, KindFacts> = {
  security: {
    title: "Security assessment",
    report: "docs/security/assessment.md",
    agent: "security-assessor",
    what: "the security",
    needed: ["Summary", "Findings", "Weak points", "Not read"],
  },
  quality: {
    title: "Quality assessment",
    report: "docs/quality/assessment.md",
    agent: "quality-assessor",
    what: "the quality of the code",
    needed: ["Summary", "Findings", "Not read"],
  },
};

/** The slug of the work that an assessment is, whatever it assesses. */
export const ASSESSMENT_SLUG = "assessment";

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

/** Whether a text is a day of the calendar, as `2026-11-30`: a day that a month has not is read as one of the next. */
function isDay(text: string): boolean {
  const time = Date.parse(`${text}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(text);
}

/**
 * What a report says of itself in its first lines, or null for a text that is no report. One whose date is no day of
 * the calendar, which only a hand can write, says nothing of when it was made, and is none for whoever reads it.
 */
export function lastAssessment(report: string): LastAssessment | null {
  const date = /^- Assessed: (\d{4}-\d{2}-\d{2})\s*$/m.exec(report)?.[1];
  const commit = /^- Commit: ([0-9a-f]{7,40})\s*$/m.exec(report)?.[1];
  if (date === undefined || commit === undefined || !isDay(date)) return null;
  const work = /^- Work: (\S+)\s*$/m.exec(report)?.[1] ?? null;
  return { date, commit, work, whole: /^## Findings\s*$/m.test(report) };
}

/** What a report counts of its findings, as its own line gives it: `1 high, 2 low`, or `none`. */
export function countedIn(report: string): string {
  return /^- Findings: (.+?)\s*$/m.exec(report)?.[1] ?? "none";
}

/** Where the whole report of an assessment is kept on the machine that made it, inside the plugin's folder in git's own. */
export function keptReport(work: string, kind: Kind): string {
  return `assessment/${work}/${kind}-report.md`;
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export interface Standing {
  kind: Kind;
  /** The text of the project's report of this kind, or null where it has none. */
  report: string | null;
  /** How long a report of this kind stays current. */
  days: number;
}

/** How each kind stands in a project: its last report, and the days that the project's profile gives the kind. */
export function standingsOf(
  profile: { securityAssessmentDays: number; qualityAssessmentDays: number },
  reports: Record<Kind, string | null>,
): Standing[] {
  return [
    { kind: "security", report: reports.security, days: profile.securityAssessmentDays },
    { kind: "quality", report: reports.quality, days: profile.qualityAssessmentDays },
  ];
}

/** How many days old the last assessment of a kind is on a day, or null where none was made. */
export function ageOf({ report }: Standing, today: string): number | null {
  const last = report === null ? null : lastAssessment(report);
  return last === null ? null : daysBetween(last.date, today);
}

/** The line of the start context that says which assessments are due, or none while every last one is current. */
export function assessmentLine(standings: Standing[], today: string): string[] {
  const due = standings.flatMap((standing) => {
    const age = ageOf(standing, today);
    if (age === null) return [`${standing.kind} (never made)`];
    // For how many days a report is current is the profile's to say: the line names the age alone.
    return age < standing.days ? [] : [`${standing.kind} (${age} days old)`];
  });
  if (due.length === 0) return [];
  return [`- Assessment due: ${due.join(", ")}. Tell the person: \`/honsha:assessment\` starts it.`];
}

interface PackBase {
  work: string;
  head: string;
  defaultBranch: string;
  /** The language of the project's documents, which the report is one of. */
  language: string;
  /** The files that git tracks, from the root. */
  tracked: string[];
  /**
   * The last assessment of this kind, with the path where its whole report can be read here, or null as that path
   * where the report was not committed whole and this machine does not hold it.
   */
  last: (LastAssessment & { readAt: string | null }) | null;
  /** The texts of the cards that the project is held against. */
  cards: string[];
}

interface SecurityPack extends PackBase {
  kind: "security";
  scans: ScanResult[];
  /** The vulnerable dependencies that the person took, each as it stands against the scan, one line each. */
  accepted: string[];
  /** The files that a path marks as sensitive, one line for each reason. */
  sensitive: string[];
}

interface QualityPack extends PackBase {
  kind: "quality";
  /** The commands of the profile's `verify`, which nobody ran for the assessor. */
  checks: string[];
  /** The text of `core/first-principles.md`. */
  principles: string;
  /** The text of `core/index.md`: when to consider what. */
  index: string;
}

export type AssessmentPack = SecurityPack | QualityPack;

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

/** What only an assessor of security reads: the scans, and the files that a path marks. */
function securityParts(input: SecurityPack): string[] {
  return [
    "## Scans",
    "",
    'What the scanners said of this commit. A scan that is missing or failed read nothing: say so under "Not read".',
    "",
    ...input.scans.map((scan) => `- ${scanLine(scan)}`),
    "",
    ...(input.accepted.length > 0
      ? [
          "## Vulnerable dependencies that the person took",
          "",
          "From the profile's `acceptedVulnerabilities`, as each stands against the scan of the dependencies.",
          "",
          ...input.accepted.map((line) => `- ${line}`),
          "",
        ]
      : []),
    "## Files that their path marks as sensitive",
    "",
    ...(input.sensitive.length > 0
      ? input.sensitive.map((line) => `- ${line}`)
      : ["None by their path: read the code to find where the project is sensitive."]),
    "",
  ];
}

/** What only an assessor of quality reads: the principles, and when to consider what. */
function qualityParts(input: QualityPack): string[] {
  return [input.principles.trim().replace(/^# /, "## "), "", asSection(input.index, ""), ""];
}

/** The one file that an assessor starts from. */
export function renderAssessmentPack(input: AssessmentPack): string {
  const checks =
    input.kind === "quality"
      ? [
          `- The project's checks, which nobody ran for you: ${input.checks.length > 0 ? input.checks.map((check) => `\`${check}\``).join(", ") : "none is set"}`,
        ]
      : [];
  return [
    `# Assessment pack: ${input.work}, ${input.kind}`,
    "",
    `- Commit: ${input.head}, the tip of \`${input.defaultBranch}\` when the assessment began`,
    `- The repository: ${input.tracked.length} tracked files`,
    "- The project's own rules and shape: `docs/project/`",
    ...checks,
    lastLine(input.last),
    `- The language of the report's text: \`${input.language}\`. Its headings and the words in square brackets stay as the form gives them.`,
    "",
    "## Files by folder",
    "",
    ...folderCounts(input.tracked),
    "",
    ...(input.kind === "security" ? securityParts(input) : qualityParts(input)),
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

/**
 * Reads an assessor's answer. Its first line names the commit; its sections are the form's. What it throws says what
 * is wrong with the answer and nothing of what to do: the one who reads it is the assessor, as its agent ends.
 */
export function parseAssessment(answer: string, kind: Kind): Assessment {
  const text = reportText(answer);
  const [first = "", ...rest] = text.split("\n");
  const commit = /^`?assessment ([0-9a-f]{7,40})`?$/.exec(first.trim())?.[1];
  if (commit === undefined) {
    throw new Error(
      `an assessment opens with \`assessment <commit>\`, and this one opens with "${first.slice(0, 80)}"`,
    );
  }
  const body = rest.join("\n").trim();
  const missing = KIND[kind].needed.filter((heading) => !new RegExp(`^## ${heading}\\s*$`, "im").test(body));
  if (missing.length > 0) {
    throw new Error(`the ${kind} assessment lacks ${missing.map((heading) => `"## ${heading}"`).join(", ")}`);
  }
  return { commit, findings: countFindings(body).findings, body };
}

/** A mark that opens a list at the start of a line, as CommonMark reads it; its kind is the bullet, or `.` or `)`. */
const LIST_MARK = /^(?:([-*+])|\d{1,9}([.)]))(?:[ \t]|$)/;
const HEADING = /^#{1,6}(?:[ \t]|$)/;
/** A line that opens a fenced block, and its mark: one of backticks is followed by none, or it opens code in a line. */
const FENCE = /^[ \t]*(`{3,}(?=[^`]*$)|~{3,})/;

/** Whether a line closes the fenced block that a mark opened: the mark's character alone, as many times or more. */
function closesFence(line: string, mark: string): boolean {
  const bare = line.trim();
  return bare.length >= mark.length && [...bare].every((each) => each === mark[0]);
}

/**
 * An assessor's text laid out as Markdown formatters agree to, for the blocks that the assessors' form is made of:
 * paragraphs, lists, headings and fenced blocks. A blank line comes before a list that follows text or a list of
 * another mark, before text that follows a list, and around a heading and a fenced block at the start of a line; no
 * two come together, and no line ends with a space. Only blank lines and the ends of lines change: every word stays
 * on its line. What formatters disagree on, such as the mark of emphasis, stays as the assessor wrote it, and so do
 * the blocks that the form has not, such as a quote, which a format check may still find wanting.
 */
function laidOut(text: string): string {
  const lines: string[] = [];
  /** Whether a blank line comes before the next line that is not blank. */
  let gap = false;
  /** The kind of the mark of the list that the lines above are in, or null where they are in none. */
  let list: string | null = null;
  /** The fenced block that the lines above are in, by the mark that closes it, and whether it is at a line's start. */
  let fence: { mark: string; outer: boolean } | null = null;
  const put = (line: string): void => {
    if (gap && lines.length > 0) lines.push("");
    gap = false;
    lines.push(line);
  };
  for (const line of text.split("\n").map((each) => each.trimEnd())) {
    if (fence !== null) {
      lines.push(line);
      if (closesFence(line, fence.mark)) {
        gap = fence.outer;
        fence = null;
      }
      continue;
    }
    if (line === "") {
      gap = true;
      continue;
    }
    const indented = line.startsWith(" ") || line.startsWith("\t");
    const mark = FENCE.exec(line)?.[1];
    if (mark !== undefined) {
      if (!indented) {
        gap = true;
        list = null;
      }
      put(line);
      fence = { mark, outer: !indented };
      continue;
    }
    // An indented line goes on with the item above it, or with its paragraph.
    if (indented) {
      put(line);
      continue;
    }
    if (HEADING.test(line)) {
      gap = true;
      put(line);
      gap = true;
      list = null;
      continue;
    }
    // A line at the start begins a block of its own where it is not of the list above: an item after text or after a
    // list of another mark, text after a list. Otherwise a formatter takes it into the block above.
    const opens = LIST_MARK.exec(line);
    const kind = opens === null ? null : (opens[1] ?? opens[2] ?? null);
    if (kind !== list) gap = true;
    list = kind;
    put(line);
  }
  return lines.join("\n");
}

export interface ReportInput {
  kind: Kind;
  /** The day, as `2026-12-06`. */
  date: string;
  /** The commit that was assessed, whole. */
  commit: string;
  work: string;
  assessment: Assessment;
  /** What the scanners said, for the kind that has scans. */
  scans: ScanResult[];
  /** The repository's folder, which the assessor may have written before a path. */
  root: string;
  /** False for the summary that a public repository commits: the same first lines and scans, without the findings. */
  whole: boolean;
}

/**
 * The report of an assessment: what was assessed and when, what the scanners said, and the assessor's own sections,
 * laid out as formatters agree to. A repository that anyone can read commits a report of its security without those
 * sections, which stay on the machine.
 */
export function renderReport({ kind, date, commit, work, assessment, scans, root, whole }: ReportInput): string {
  const found = findingsLine(assessment.findings);
  const sections = whole
    ? withoutRoot(laidOut(assessment.body), root)
    : [
        "## Findings not committed",
        "",
        "Anyone can read this repository (`public` in `honsha.json`), so what was found is not written here. The whole",
        `report is on the machine that made the assessment, in the plugin's folder inside git's own: \`${keptReport(work, kind)}\`.`,
      ].join("\n");
  return [
    `# ${KIND[kind].title}`,
    "",
    `- Assessed: ${date}`,
    `- Commit: ${commit}`,
    `- Work: ${work}`,
    `- Findings: ${found === "" ? "none" : found.trim().slice(1, -1)}`,
    "",
    ...(kind === "security"
      ? ["## Scans", "", ...scans.map((scan) => `- ${scanLine({ ...scan, log: null })}`), ""]
      : []),
    sections,
    "",
  ].join("\n");
}
