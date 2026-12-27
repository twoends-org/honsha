// The parts of an assessment that work on text alone: what a report says of itself, the pack that an assessor starts
// from, its answer, and the report that is made of it.

import { isDay } from "../../base/days.ts";
import { countFindings, findingsLine, reportText, type Severity } from "../../base/findings.ts";
import { fencesIn, laidOut } from "../../base/markdown.ts";
import type { Assessor } from "../../base/module.ts";
import { asSection, opening, shownName, withoutFolders } from "../../base/text.ts";

export interface LastAssessment {
  /** As `2026-12-06`. */
  date: string;
  commit: string;
  /** What the change that made it was called, or null where the report does not say. */
  change: string | null;
  /** False where the report was committed as the count of its findings alone. */
  whole: boolean;
}

/** Null for a text that is no report, as one whose date is no day of the calendar, which only a hand can write. */
export function lastAssessment(report: string): LastAssessment | null {
  const date = /^- Assessed: (\d{4}-\d{2}-\d{2})\s*$/m.exec(report)?.[1];
  const commit = /^- Commit: ([0-9a-f]{7,40})\s*$/m.exec(report)?.[1];
  if (date === undefined || commit === undefined || !isDay(date)) return null;
  const change = /^- Change: (\S+)\s*$/m.exec(report)?.[1] ?? null;
  return { date, commit, change, whole: /^## Findings\s*$/m.test(report) };
}

/** As `1 high, 2 low`, or `none`. */
export function countedIn(report: string): string {
  const counted = /^- Findings: (.*)$/m.exec(report)?.[1]?.trim() ?? "";
  return counted === "" ? "none" : counted;
}

/** From the plugin's folder inside git's own. */
export const keptReport = (change: string, kind: string): string => `assessment/${change}/${kind}-report.md`;

const FOLDERS_SHOWN = 25;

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
  language: string;
  tracked: string[];
  /**
   * `readAt` is the path of its whole report, or null where that was not committed and this machine does not hold it.
   */
  last: (LastAssessment & { readAt: string | null }) | null;
  /** Lines of Markdown for this assessor alone. */
  own: string[];
  cards: string[];
}

function lastLine(last: AssessmentPack["last"]): string {
  if (last === null) return "- The last assessment: none, this is the first";
  const made = `made on ${last.date} on commit ${last.commit}`;
  if (last.readAt !== null) return `- The last assessment: \`${last.readAt}\`, ${made}`;
  return `- The last assessment: ${made}. Its findings were not committed and are not on this machine: there is no report to read, and no "Since the last assessment" to write`;
}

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

/** Cut at the `##` headings, given in small letters; what comes before the first has "" for one. */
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
 * Throws what is wrong with the answer and not what to do about it: the assessor reads it, as its agent ends. A block
 * that nothing closes hides the headings after it, so such an answer is refused: its section for this machine alone
 * could not be told from the others.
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
  // Laid out before anything is looked for, as the report is: each section has to end at the same line in both.
  const body = laidOut(rest.join("\n")).trim();
  const there = new Set(partsOf(body).map(({ heading }) => heading));
  const missing = headings.filter((heading) => !there.has(heading.toLowerCase()));
  if (missing.length > 0) {
    throw new Error(`the ${kind} assessment lacks ${missing.map((heading) => `"## ${heading}"`).join(", ")}`);
  }
  // The count is committed, so it leaves out the section that no commit holds.
  const counted = unsaid === undefined ? body : instead(body, unsaid, "none");
  return { commit, findings: countFindings(counted).findings, body };
}

/** False where the heading is not found, so that the reader is sent to look. */
export function saysNone(report: string, heading: string): boolean {
  const said = partsOf(report).filter((part) => part.heading === heading.toLowerCase());
  return said.length > 0 && said.every(({ lines }) => /^(?:none\.?)?$/i.test(lines.slice(1).join("\n").trim()));
}

/** The text with `words` under every heading of that name. */
const instead = (text: string, heading: string, words: string): string =>
  partsOf(text)
    .flatMap((part) => (part.heading === heading.toLowerCase() ? [`## ${heading}`, "", words, ""] : part.lines))
    .join("\n")
    .trim();

interface ReportInput {
  title: string;
  kind: string;
  date: string;
  /** The commit that was assessed, whole. */
  commit: string;
  change: string;
  assessment: Assessment;
  measured: string[];
  /** The folders of this machine to take off the paths that the assessor wrote. */
  folders: string[];
  /**
   * Why the findings are not committed (`heldBecause`), and the report is then their count alone; null for the whole
   * report.
   */
  held: string | null;
  /** The heading of the section that this copy leaves out, since no commit may hold it. */
  unsaid?: string | undefined;
}

export function renderReport(input: ReportInput): string {
  const { title, kind, date, commit, change, assessment, measured, folders, held, unsaid } = input;
  const found = findingsLine(assessment.findings);
  // The same words whether it saw something or not: that there is something would say where to look.
  const kept = `No commit says what was seen here: the whole report is on the machine that made the assessment, in the plugin's folder inside git's own, \`${keptReport(change, kind)}\`.`;
  const sections =
    held === null
      ? // The section goes before the folders do: a folder taken off a line may leave the mark of a block.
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
