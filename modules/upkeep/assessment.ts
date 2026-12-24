// The parts of an assessment that work on text alone: what a report says of itself, the pack that an assessor starts
// from, its answer, and the report that is made of it. What an assessor is, the module that it is of says.

import { isDay } from "../../base/days.ts";
import { countFindings, findingsLine, reportText, type Severity } from "../../base/findings.ts";
import { laidOut } from "../../base/markdown.ts";
import type { Assessor } from "../../base/module.ts";
import { asSection, opening, shownName, withoutFolders } from "../../base/text.ts";

export interface LastAssessment {
  /** The day it was made, as `2026-12-06`. */
  date: string;
  commit: string;
  /** What the change that made it was called, or null where the report does not say. */
  change: string | null;
  /** Whether the report holds its findings, or is the summary that a public repository commits. */
  whole: boolean;
}

/**
 * What a report says of itself in its first lines, or null for a text that is no report. One whose date is no day of
 * the calendar, which only a hand can write, says nothing of when it was made, and is none for whoever reads it.
 */
export function lastAssessment(report: string): LastAssessment | null {
  const date = /^- Assessed: (\d{4}-\d{2}-\d{2})\s*$/m.exec(report)?.[1];
  const commit = /^- Commit: ([0-9a-f]{7,40})\s*$/m.exec(report)?.[1];
  if (date === undefined || commit === undefined || !isDay(date)) return null;
  const change = /^- Change: (\S+)\s*$/m.exec(report)?.[1] ?? null;
  return { date, commit, change, whole: /^## Findings\s*$/m.test(report) };
}

/** What a report counts of its findings, as its own line gives it: `1 high, 2 low`, or `none`. */
export function countedIn(report: string): string {
  const counted = /^- Findings: (.*)$/m.exec(report)?.[1]?.trim() ?? "";
  return counted === "" ? "none" : counted;
}

/** Where the whole report of an assessment is kept on the machine that made it, inside the plugin's folder in git's own. */
export const keptReport = (change: string, kind: string): string => `assessment/${change}/${kind}-report.md`;

/** The most folders that the pack counts files of: the rest is one line. */
const FOLDERS_SHOWN = 25;

/**
 * How the tracked files spread over the folders of the root: `src/ (120)`, and the root's own files as `. (7)`. The
 * names are git's own, and a folder is shown quoted where it has to be.
 */
export function folderCounts(tracked: string[]): string[] {
  const counts = new Map<string, number>();
  for (const file of tracked) {
    const folder = file.includes("/") ? `${file.slice(0, file.indexOf("/"))}/` : ".";
    counts.set(folder, (counts.get(folder) ?? 0) + 1);
  }
  const lines = [...counts]
    .toSorted(([one, some], [other, others]) => others - some || one.localeCompare(other))
    .map(([folder, count]) => `- \`${shownName(folder)}\` (${count})`);
  if (lines.length <= FOLDERS_SHOWN) return lines;
  return [...lines.slice(0, FOLDERS_SHOWN), `- and ${lines.length - FOLDERS_SHOWN} folders more`];
}

export interface AssessmentPack {
  name: string;
  kind: string;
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
  /** What is the assessor's own, as lines of Markdown. */
  own: string[];
  /** The texts of the cards that the project is held against. */
  cards: string[];
}

function lastLine(last: AssessmentPack["last"]): string {
  if (last === null) return "- The last assessment: none, this is the first";
  const made = `made on ${last.date} on commit ${last.commit}`;
  if (last.readAt !== null) return `- The last assessment: \`${last.readAt}\`, ${made}`;
  return `- The last assessment: ${made}. Its findings were not committed and are not on this machine: there is no report to read, and no "Since the last assessment" to write`;
}

/** The one file that an assessor starts from. */
export function renderAssessmentPack(input: AssessmentPack): string {
  return [
    `# Assessment pack: ${input.name}, ${input.kind}`,
    "",
    `- Commit: ${input.head}, where the project stood when the assessment began`,
    `- The repository: ${input.tracked.length} tracked files`,
    "- The project's own rules and shape: `docs/project/`",
    lastLine(input.last),
    `- The language of the report's text: \`${input.language}\`. Its headings and the words in square brackets stay as the form gives them.`,
    "",
    "## Files by folder",
    "",
    ...folderCounts(input.tracked),
    "",
    ...input.own,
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
export function parseAssessment(answer: string, { kind, headings }: Pick<Assessor, "kind" | "headings">): Assessment {
  const text = reportText(answer);
  const [first = "", ...rest] = text.split("\n");
  const commit = /^`?assessment ([0-9a-f]{7,40})`?$/.exec(first.trim())?.[1];
  if (commit === undefined) {
    throw new Error(
      `an assessment opens with \`assessment <commit>\`, and this one opens with "${first.slice(0, 80)}"`,
    );
  }
  const body = rest.join("\n").trim();
  const missing = headings.filter((heading) => !new RegExp(`^## ${heading}\\s*$`, "im").test(body));
  if (missing.length > 0) {
    throw new Error(`the ${kind} assessment lacks ${missing.map((heading) => `"## ${heading}"`).join(", ")}`);
  }
  return { commit, findings: countFindings(body).findings, body };
}

interface ReportInput {
  title: string;
  kind: string;
  /** The day, as `2026-12-06`. */
  date: string;
  /** The commit that was assessed, whole. */
  commit: string;
  change: string;
  assessment: Assessment;
  /** What was run for the assessor, one line each. */
  measured: string[];
  /** The folders that the assessor may have written before a path, as `withoutFolders` takes them. */
  folders: string[];
  /**
   * Null for the whole report. Otherwise why the findings are not committed, as `heldBecause` gives it: the report
   * is then the summary, with the same first lines and without the findings.
   */
  held: string | null;
}

/**
 * The report of an assessment: what was assessed and when, what was run for it, and the assessor's own sections, laid
 * out as formatters agree to. Where they are held back, those sections stay on the machine.
 */
export function renderReport(input: ReportInput): string {
  const { title, kind, date, commit, change, assessment, measured, folders, held } = input;
  const found = findingsLine(assessment.findings);
  const sections =
    held === null
      ? withoutFolders(laidOut(assessment.body), folders)
      : [
          "## Findings not committed",
          "",
          `${opening(held)}, so what was found is not written here. The whole`,
          `report is on the machine that made the assessment, in the plugin's folder inside git's own: \`${keptReport(change, kind)}\`.`,
        ].join("\n");
  return [
    `# ${title}`,
    "",
    `- Assessed: ${date}`,
    `- Commit: ${commit}`,
    `- Change: ${change}`,
    `- Findings: ${found === "" ? "none" : found.trim().slice(1, -1)}`,
    "",
    // What a scan found is a finding too: a rule that says which key is in the history tells where to look for it.
    ...(measured.length > 0 && held === null ? ["## Scans", "", ...measured.map((line) => `- ${line}`), ""] : []),
    sections,
    "",
  ].join("\n");
}
