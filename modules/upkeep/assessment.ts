// The parts of an assessment that work on text alone: what a report says of itself, the pack that an assessor starts
// from, its answer, and the report that is made of it. What an assessor is, the module that it is of says.

import { isDay } from "../../base/days.ts";
import { countFindings, findingsLine, reportText, type Severity } from "../../base/findings.ts";
import { fencesIn, laidOut } from "../../base/markdown.ts";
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

/** A text cut at its `##` headings, each part with its own in small letters: what comes before the first has none. */
function partsOf(text: string): { heading: string; lines: string[] }[] {
  const lines = text.split("\n");
  const fences = fencesIn(lines);
  const parts = [{ heading: "", lines: [] as string[] }];
  for (const [at, line] of lines.entries()) {
    if (fences[at] === null && line.startsWith("## "))
      parts.push({ heading: line.slice("## ".length).trim().toLowerCase(), lines: [] });
    parts.at(-1)?.lines.push(line);
  }
  return parts;
}

/**
 * Reads an assessor's answer. Its first line names the commit; its sections are the form's. What it throws says what
 * is wrong with the answer and nothing of what to do: the one who reads it is the assessor, as its agent ends. A heading
 * inside a fenced block is none, and a block that nothing closes holds those after it: so no answer passes whose section
 * for this machine alone could not be told from the others.
 */
export function parseAssessment(
  answer: string,
  { kind, headings, unsaid }: Pick<Assessor, "kind" | "headings" | "unsaid">,
): Assessment {
  const text = reportText(answer);
  const [first = "", ...rest] = text.split("\n");
  const commit = /^`?assessment ([0-9a-f]{7,40})`?$/.exec(first.trim())?.[1];
  if (commit === undefined) {
    throw new Error(
      `an assessment opens with \`assessment <commit>\`, and this one opens with "${first.slice(0, 80)}"`,
    );
  }
  // Laid out before anything is looked for: the report is made of these same lines, and so ends each where this does.
  const body = laidOut(rest.join("\n")).trim();
  const there = new Set(partsOf(body).map(({ heading }) => heading));
  const missing = headings.filter((heading) => !there.has(heading.toLowerCase()));
  if (missing.length > 0) {
    throw new Error(`the ${kind} assessment lacks ${missing.map((heading) => `"## ${heading}"`).join(", ")}`);
  }
  // The count is committed: it says nothing of what no commit holds.
  const counted = unsaid === undefined ? body : instead(body, unsaid, "none");
  return { commit, findings: countFindings(counted).findings, body };
}

/**
 * Whether a report says under a heading that there is nothing. One in which the heading cannot be found does not say it, so
 * that its reader is sent to look.
 */
export function saysNone(report: string, heading: string): boolean {
  const said = partsOf(report).filter((part) => part.heading === heading.toLowerCase());
  return said.length > 0 && said.every(({ lines }) => /^(?:none\.?)?$/i.test(lines.slice(1).join("\n").trim()));
}

/** A report's text with other words under a heading, wherever it stands. */
const instead = (text: string, heading: string, words: string): string =>
  partsOf(text)
    .flatMap((part) => (part.heading === heading.toLowerCase() ? [`## ${heading}`, "", words, ""] : part.lines))
    .join("\n")
    .trim();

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
  /** The heading of the section that this copy of the report leaves out, where the assessor has one that no commit holds. */
  unsaid?: string | undefined;
}

/**
 * The report of an assessment: what was assessed and when, what was run for it, and the assessor's own sections, laid
 * out as formatters agree to. Where they are held back, those sections stay on the machine.
 */
export function renderReport(input: ReportInput): string {
  const { title, kind, date, commit, change, assessment, measured, folders, held, unsaid } = input;
  const found = findingsLine(assessment.findings);
  // The same words whether it saw something or not: that there is something would say where to look.
  const kept = `No commit says what was seen here: the whole report is on the machine that made the assessment, in the plugin's folder inside git's own, \`${keptReport(change, kind)}\`.`;
  const sections =
    held === null
      ? // Taken out before a folder is, which may leave a line that reads as another one.
        withoutFolders(unsaid === undefined ? assessment.body : instead(assessment.body, unsaid, kept), folders)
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
