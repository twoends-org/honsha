// The file of a piece of work, `docs/work/<number>-<slug>.md`: its name, its text and what it lacks. Everything here
// works on text alone, so that it is tested without a repository. The headings are the template's, in English
// whatever the project's language, since this file reads them.

export const LANES = ["quick", "standard", "planned"] as const;
export type Lane = (typeof LANES)[number];

export const WORK_FOLDER = "docs/work";
/**
 * What of a work's branch is its change, as git takes paths: all of it but the work's own file, which holds the
 * author's account, which the reviewers do not read. Every other file, under the works' folder too, is reviewed and
 * measured as any other. A work's name holds no character that git would read as a pattern.
 */
export function reviewedPaths(work: string): string[] {
  return [".", `:(exclude)${WORK_FOLDER}/${work}.md`];
}
export const BRANCH_PREFIX = "work/";

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const SLUG_LIMIT = 50;
// The number is written in four digits, and in as many as it needs past 9999.
const NAME = /^(\d{4,})-[a-z0-9]+(-[a-z0-9]+)*$/;

export function isLane(value: string): value is Lane {
  return (LANES as readonly string[]).includes(value);
}

export function checkSlug(slug: string): void {
  if (!SLUG.test(slug) || slug.length > SLUG_LIMIT) {
    throw new Error(
      `"${slug}" is no name for a work: use lower-case letters, digits and hyphens, ${SLUG_LIMIT} characters at most`,
    );
  }
}

export function workName(number: number, slug: string): string {
  return `${String(number).padStart(4, "0")}-${slug}`;
}

/** The name of the work that a branch belongs to, or null for a branch that is no work's. */
export function nameOfBranch(branch: string): string | null {
  const name = branch.startsWith(BRANCH_PREFIX) ? branch.slice(BRANCH_PREFIX.length) : "";
  return NAME.test(name) ? name : null;
}

/** The highest number among names of works, files or branches; what is no work's name counts for nothing. */
export function highestNumber(names: Iterable<string>): number {
  let highest = 0;
  for (const name of names) {
    const number = Number(NAME.exec(name)?.[1] ?? 0);
    if (number > highest) highest = number;
  }
  return highest;
}

export function titleOfSlug(slug: string): string {
  const words = slug.replaceAll("-", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function renderWork(template: string, values: Record<string, string>): string {
  return template.replaceAll(/\{\{(\w+)\}\}/g, (whole, key: string) => values[key] ?? whole);
}

export interface Work {
  title: string;
  /** The lines `- Key: value` under the title. */
  header: Map<string, string>;
  /** The lines of each section, by its heading: `Scope`, or `Outcome/What changed` for one under another. */
  sections: Map<string, string[]>;
}

/** The one section that has sections under it. Elsewhere a `###` line is the author's own text, as in a plan with parts. */
const WITH_PARTS = "Outcome";

export function parseWork(text: string): Work {
  const work: Work = { title: "", header: new Map(), sections: new Map() };
  let section: string | null = null;
  let parent = "";
  let fenced = false;
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith("```")) fenced = !fenced;
    const [, level, heading] = fenced ? [] : (/^(##|###) (.*)$/.exec(line) ?? []);
    if (level !== undefined && heading !== undefined && (level === "##" || parent === WITH_PARTS)) {
      const name = heading.trim();
      if (level === "##") parent = name;
      section = level === "##" ? name : `${parent}/${name}`;
      work.sections.set(section, []);
    } else if (section !== null) {
      work.sections.get(section)?.push(line);
    } else if (line.startsWith("# ")) {
      work.title = line.slice(2).trim();
    } else {
      const [, key, value] = /^- ([A-Za-z ]+): (.*)$/.exec(line) ?? [];
      if (key !== undefined && value !== undefined) work.header.set(key, value.trim());
    }
  }
  return work;
}

/**
 * A line that the template gave and nobody replaced: nothing but `<words>`, after a list's or a quote's mark. A link
 * written in angle brackets, as `<https://example.com>`, is none: it opens with a scheme and holds no space.
 */
const PLACEHOLDER = /^[\s>*-]*(?:\d+\.\s+)?<(?![a-z][a-z0-9+.-]*:\S*>)[^<>]*>\s*$/i;

function isFilled(lines: string[] | undefined): boolean {
  const written = (lines ?? []).filter((line) => line.trim() !== "");
  return written.length > 0 && !written.some((line) => PLACEHOLDER.test(line));
}

/** What the plan of a work lacks before code may be written: nothing in the quick lane, which has no plan. */
export function planProblems(work: Work): string[] {
  if (work.header.get("Lane") === "quick") return [];
  const problems: string[] = [];
  const plan = work.sections.get("Plan") ?? [];
  const approval = plan.map((line) => /^Approved:\s*(.*)$/.exec(line)?.[1]).find((value) => value !== undefined);
  if (!isFilled(plan.filter((line) => !line.startsWith("Approved:")))) problems.push('"Plan" is not filled in');
  if (approval === undefined || approval.trim() === "" || PLACEHOLDER.test(approval)) {
    problems.push('"Plan" is not approved: once the person has said yes, write their words after "Approved:"');
  }
  return problems;
}

/** The sections that hold what the person asked and approved: a review reads the change against them. */
export const ASKED_SECTIONS = ["Intent", "Scope", "Acceptance criteria", "Plan"];

/** Whether a text of a work's file holds a plan that the person approved. The quick lane has none. */
export function isApproved(text: string): boolean {
  const work = parseWork(text);
  return work.header.get("Lane") !== "quick" && planProblems(work).length === 0;
}

/** The lines of a section that hold something, without the space around them. */
function writtenLines(work: Work, section: string): string[] {
  return (work.sections.get(section) ?? []).map((line) => line.trim()).filter((line) => line !== "");
}

/**
 * How what a work asks differs between two texts of its file: for each section that changed its name, then the lines
 * that went, after `-`, and those that came, after `+`. Nothing where both ask the same.
 */
export function askedChanges(before: string, now: string): string[] {
  const [old, current] = [parseWork(before), parseWork(now)];
  return ASKED_SECTIONS.flatMap((section) => {
    const [was, is] = [writtenLines(old, section), writtenLines(current, section)];
    const went = was.filter((line) => !is.includes(line));
    const came = is.filter((line) => !was.includes(line));
    if (went.length + came.length === 0) return [];
    return [`${section}:`, ...went.map((line) => `  - ${line}`), ...came.map((line) => `  + ${line}`)];
  });
}

/** The sections, beside the plan, that are filled in before the work is done, and those that are after it. */
const ASKED_FILLED = ["Intent", "Scope", "Acceptance criteria"];
const OUTCOME_FILLED = ["Outcome/What changed", "Outcome/Deviations", "Outcome/Left over"];

/** What the quick lane's file does not hold: a change of a few lines is said by its intent and by what changed. */
export const NOT_IN_QUICK = ["Scope", "Acceptance criteria", "Plan"];

/** Which of these sections a work's file has not filled in, without those that the quick lane's file does not hold. */
function notFilled(work: Work, sections: string[]): string[] {
  const quick = work.header.get("Lane") === "quick";
  return sections
    .filter((section) => !(quick && NOT_IN_QUICK.includes(section)) && !isFilled(work.sections.get(section)))
    .map((section) => `"${section.replace("/", ": ")}" is not filled in`);
}

/**
 * What a work's file lacks of what the person asked and approved, which a review reads the change against. The
 * outcome is none of it: it is written after the review.
 */
export function askedProblems(text: string): string[] {
  const work = parseWork(text);
  const problems = notFilled(work, ASKED_FILLED);
  const criteria = work.sections.get("Acceptance criteria");
  if (isFilled(criteria) && !criteria?.some((line) => /^\d+\.\s+\S/.test(line))) {
    problems.push('"Acceptance criteria" holds no numbered criterion');
  }
  return [...problems, ...planProblems(work)];
}

/** What a work's file lacks before the work can be closed, each as a line for whoever has to complete it. */
export function workProblems(text: string): string[] {
  const work = parseWork(text);
  const lane = work.header.get("Lane") ?? "";
  const wrong = isLane(lane) ? [] : [`"Lane" must be ${LANES.join(", ")}: it is "${lane}"`];
  return [...wrong, ...askedProblems(text), ...notFilled(work, OUTCOME_FILLED)];
}

/** Takes a `## ` section out, with all that is under it. */
export function removeSection(text: string, heading: string): string {
  const lines = text.split(/\r?\n/);
  const start = lines.indexOf(heading);
  if (start === -1) return text;
  const next = lines.findIndex((line, index) => index > start && line.startsWith("## "));
  return [...lines.slice(0, start), ...lines.slice(next === -1 ? lines.length : next)].join("\n");
}

/** A `## ` section with all that is under it, as lines, or null where the text has none of that heading. */
function wholeSection(text: string, heading: string): string[] | null {
  const lines = text.split(/\r?\n/);
  const start = lines.indexOf(heading);
  if (start === -1) return null;
  const next = lines.findIndex((line, index) => index > start && line.startsWith("## "));
  return lines.slice(start, next === -1 ? lines.length : next);
}

/**
 * The text of a work's pull request: a line that names the work's file by its path from the root, then its outcome as
 * the file holds it, the part that the person approves at the end. The rest of the file is in the change already, and
 * a copy would grow stale where the work is reopened. The outcome is read outside fenced blocks, as `parseWork` reads
 * headings.
 */
export function pullRequestText(text: string, path: string): string {
  const outcome: string[] = [];
  let fenced = false;
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith("```")) fenced = !fenced;
    const heading = fenced ? undefined : /^## (.*)$/.exec(line)?.[1]?.trim();
    if (heading !== undefined && outcome.length > 0) break;
    if (heading === "Outcome" || outcome.length > 0) outcome.push(line);
  }
  const intro = `The work's file, with what was asked and the plan: \`${path}\`.`;
  return `${[intro, "", ...outcome].join("\n").trimEnd()}\n`;
}

/**
 * The file of a work that takes a larger lane: the lane's name on its line and, for a work that was quick, the
 * sections that its file lacks, as the template gives them, before the outcome. A lane is never made smaller.
 */
export function raiseLane(text: string, lane: Lane, template: string): string {
  const now = parseWork(text).header.get("Lane") ?? "";
  if (!isLane(now)) throw new Error(`"Lane" must be ${LANES.join(", ")}, alone on its line: it is "${now}"`);
  if (now === lane) throw new Error(`the work is in the ${lane} lane already`);
  if (LANES.indexOf(lane) < LANES.indexOf(now))
    throw new Error(`a lane is never made smaller: the work is in the ${now} lane`);
  let lines = text
    .replaceAll("\r\n", "\n")
    .replace(/^- Lane: .*$/m, `- Lane: ${lane}`)
    .split("\n");
  for (const section of NOT_IN_QUICK) {
    const added = lines.includes(`## ${section}`) ? null : wholeSection(template, `## ${section}`);
    if (added === null) continue;
    const outcome = lines.indexOf("## Outcome");
    const at = outcome === -1 ? lines.length : outcome;
    lines = [...lines.slice(0, at), ...added, ...lines.slice(at)];
  }
  return lines.join("\n");
}

/** Replaces what is under a heading, up to the next heading of any level, and adds the section where it is missing. */
export function replaceSection(text: string, heading: string, body: string[]): string {
  const lines = text.split(/\r?\n/);
  const start = lines.indexOf(heading);
  const section = [heading, "", ...body, ""];
  if (start === -1) return `${lines.join("\n").trimEnd()}\n\n${section.join("\n")}`;
  const next = lines.findIndex((line, index) => index > start && /^#{1,6} /.test(line));
  const end = next === -1 ? lines.length : next;
  return [...lines.slice(0, start), ...section, ...lines.slice(end)].join("\n");
}

export function isClosed(text: string): boolean {
  return parseWork(text).header.get("Status") === "closed";
}

/** The file of a closed work that is worked on again: open, with no day of closing. What was verified stays until the next close. */
export function reopenWork(text: string): string {
  return text
    .replaceAll("\r\n", "\n")
    .replace(/^- Status: .*$/m, "- Status: open")
    .replace(/^- Closed: .*\n/m, "");
}

/** The file of a work that is closed: its status, the day, and how it was verified. */
export function closeWork(text: string, verification: string[], date: string): string {
  const lastEntry = /^- Opened: .*$/m.test(text) ? /^- Opened: .*$/m : /^- Status: .*$/m;
  const closed = text
    .replaceAll("\r\n", "\n")
    .replace(lastEntry, (entry) => `${entry}\n- Closed: ${date}`)
    .replace(/^- Status: .*$/m, "- Status: closed");
  return replaceSection(closed, "### Verification", verification);
}
