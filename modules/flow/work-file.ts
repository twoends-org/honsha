// The file of a piece of work, `docs/work/<number>-<slug>.md`: its name, its text and what it lacks. Everything here
// works on text alone, so that it is tested without a repository. The headings are the template's, in English
// whatever the project's language, since this file reads them.

import { fencesIn } from "../../base/markdown.ts";

export const LANES = ["quick", "standard", "planned"] as const;
export type Lane = (typeof LANES)[number];

export const WORK_FOLDER = "docs/work";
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

/** The number of a work as its name holds it: `0007`. */
const workNumber = (number: number): string => String(number).padStart(4, "0");

export function workName(number: number, slug: string): string {
  return `${workNumber(number)}-${slug}`;
}

/** What a work's name says after its number. */
export const slugOf = (name: string): string => name.replace(/^\d+-/, "");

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

interface Work {
  title: string;
  /** The lines `- Key: value` under the title. */
  header: Map<string, string>;
  /** The lines of each section, by its heading: `Scope`, or `Outcome/What changed` for one under another. */
  sections: Map<string, string[]>;
}

/** The one section that has sections under it. Elsewhere a `###` line is the author's own text, as in a plan with parts. */
const WITH_PARTS = "Outcome";

/** A line that a work's file takes for a heading: `## Scope`, or `### Deviations` under the outcome. */
interface Heading {
  level: "##" | "###";
  name: string;
  /** The section that a `###` heading is a part of, and the heading's own name for a `##` one. */
  parent: string;
}

/**
 * What each line of a work's file is as a heading, or null where it is none: a `##` line outside a fenced block, and
 * a `###` line there under the outcome alone. Whatever reads the file or writes in it asks this, so that both find a
 * section at the same line.
 */
function headingsOf(lines: string[]): (Heading | null)[] {
  let parent = "";
  const fences = fencesIn(lines);
  return lines.map((line, at) => {
    const [, level, heading] = fences[at] === null ? (/^(##|###) (.*)$/.exec(line) ?? []) : [];
    if (heading === undefined || (level !== "##" && level !== "###")) return null;
    if (level === "###" && parent !== WITH_PARTS) return null;
    const name = heading.trim();
    if (level === "##") parent = name;
    return { level, name, parent };
  });
}

/** Where a section of a work's file stands, as lines: its heading's, and the one past its last. */
interface Place {
  start: number;
  end: number;
}

/**
 * Where the section under a heading stands, given as its line, `## Plan` or `### Review`, or null where the file has
 * none. A `##` section runs to the next `##` heading, with its parts, and a part to the next heading of either
 * level.
 */
function placeOf(lines: string[], heading: string): Place | null {
  const headings = headingsOf(lines);
  const start = headings.findIndex((each) => each !== null && `${each.level} ${each.name}` === heading);
  const level = headings[start]?.level;
  if (level === undefined) return null;
  const next = headings.findIndex(
    (each, index) => index > start && each !== null && (level === "###" || each.level === "##"),
  );
  return { start, end: next === -1 ? lines.length : next };
}

export function parseWork(text: string): Work {
  const work: Work = { title: "", header: new Map(), sections: new Map() };
  let section: string | null = null;
  const lines = text.split(/\r?\n/);
  const headings = headingsOf(lines);
  for (const [index, line] of lines.entries()) {
    const heading = headings[index] ?? null;
    if (heading !== null) {
      section = heading.level === "##" ? heading.name : `${heading.parent}/${heading.name}`;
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

/** The line of a plan that names what the work writes: paths from the root, a folder's with a slash at its end. */
const WRITES = /^Writes:\s*(.*)$/;

/**
 * The lines of a plan that name what the work writes: the one that begins it, and those that it goes on in, which
 * follow a line that a comma ends or, where the first names nothing, are the items of a list.
 */
function writesLines(plan: string[]): string[] {
  const start = plan.findIndex((line) => WRITES.test(line));
  if (start === -1) return [];
  const item = WRITES.exec(plan[start] ?? "")?.[1] === "" ? /^\s*[-*+]\s+\S/ : null;
  const goesOn = (at: number): boolean =>
    item?.test(plan[at] ?? "") === true || (/,\s*$/.test(plan[at - 1] ?? "") && /\S/.test(plan[at] ?? ""));
  let end = start + 1;
  while (goesOn(end)) end += 1;
  return plan.slice(start, end);
}

/** The lines of a plan without those that name what the work writes. */
function withoutWrites(plan: string[]): string[] {
  const start = plan.findIndex((line) => WRITES.test(line));
  return start === -1 ? plan : [...plan.slice(0, start), ...plan.slice(start + writesLines(plan).length)];
}

/** The paths that the plan of a work says that it writes, without the slash that ends a folder's. */
export function writesOf(text: string): string[] {
  return writesLines(parseWork(text).sections.get("Plan") ?? [])
    .map((line) => (WRITES.exec(line)?.[1] ?? line).replace(/^\s*[-*+]\s+/, ""))
    .filter((paths) => !PLACEHOLDER.test(paths))
    .flatMap((paths) => paths.split(","))
    .map((path) => path.replaceAll("`", "").trim().replace(/^\.\//, "").replace(/\/+$/, ""))
    .filter((path) => path !== "");
}

const within = (path: string, folder: string): boolean => path === folder || path.startsWith(`${folder}/`);

/** Those of our paths that another work writes too, or writes something in, or that lie in a folder which it writes. */
export const meeting = (ours: string[], theirs: string[]): string[] =>
  ours.filter((path) => theirs.some((other) => within(path, other) || within(other, path)));

const NOT_APPROVED =
  '"Plan" is not approved: once the person has said yes, write what they decided, with its day, after "Approved:"';

/** Whether a problem of a work's file is that its plan waits for the person, who reads one that lacks nothing else. */
export const isMissingApproval = (problem: string): boolean => problem === NOT_APPROVED;

/** What the plan of a work lacks before code may be written: nothing in the quick lane, which has no plan. */
export function planProblems(work: Work): string[] {
  if (work.header.get("Lane") === "quick") return [];
  const problems: string[] = [];
  const plan = work.sections.get("Plan") ?? [];
  const approval = plan.map((line) => /^Approved:\s*(.*)$/.exec(line)?.[1]).find((value) => value !== undefined);
  if (!isFilled(withoutWrites(plan).filter((line) => !line.startsWith("Approved:"))))
    problems.push('"Plan" is not filled in');
  if (approval === undefined || approval.trim() === "" || PLACEHOLDER.test(approval)) {
    problems.push(NOT_APPROVED);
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

/** The lines of a section that hold something, without the space around them, and without the paths that a plan foresaw. */
function writtenLines(work: Work, section: string): string[] {
  return withoutWrites(work.sections.get(section) ?? [])
    .map((line) => line.trim())
    .filter((line) => line !== "");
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
  const place = placeOf(lines, heading);
  return place === null ? text : [...lines.slice(0, place.start), ...lines.slice(place.end)].join("\n");
}

/** A `## ` section with all that is under it, as lines, or null where the text has none of that heading. */
function wholeSection(text: string, heading: string): string[] | null {
  const lines = text.split(/\r?\n/);
  const place = placeOf(lines, heading);
  return place === null ? null : lines.slice(place.start, place.end);
}

/**
 * The text of a work's pull request: a line that names the work's file by its path from the root, then its outcome as
 * the file holds it, the part that the person approves at the end. The rest of the file is in the change already, and
 * a copy would grow stale where the work is reopened. The outcome is read outside fenced blocks, as `parseWork` reads
 * headings.
 */
export function pullRequestText(text: string, path: string): string {
  const lines = text.split(/\r?\n/);
  const place = placeOf(lines, "## Outcome");
  const outcome = place === null ? [] : lines.slice(place.start, place.end);
  const intro = `The work's file, with what was asked and the plan: \`${path}\`.`;
  return `${[intro, "", ...outcome].join("\n").trimEnd()}\n`;
}

/** The line that a raised lane leaves under Deviations, of whatever lane: nobody has yet written why. */
const WHY_RAISED = /^<why the work took the \w+ lane>$/;

/**
 * The lines of a work's file with, under Deviations, a line that waits for why the work took this lane: in the place
 * of "none", or after what is written there. It is a line that the template could have given, so the close refuses
 * the work until someone writes the reason in its place. A file with no such section is left as it is.
 */
function askWhyRaised(lines: string[], lane: Lane): string[] {
  // Under the outcome alone: elsewhere a `###` line is the author's own text.
  const place = placeOf(lines, "### Deviations");
  if (place === null) return lines;
  const { start, end } = place;
  const written = lines
    .slice(start + 1, end)
    .filter((line) => !WHY_RAISED.test(line.trim()))
    .join("\n")
    .trim();
  const kept = written === "" || /^none\.?$/i.test(written) ? [] : [...written.split("\n"), ""];
  return [...lines.slice(0, start + 1), "", ...kept, `<why the work took the ${lane} lane>`, "", ...lines.slice(end)];
}

/**
 * The file of a work that takes a larger lane: the lane's name on its line, for a work that was quick the sections
 * that its file lacks, as the template gives them, before the outcome, and under Deviations a line that waits for the
 * reason. A lane is never made smaller.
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
    const added = placeOf(lines, `## ${section}`) !== null ? null : wholeSection(template, `## ${section}`);
    if (added === null) continue;
    const at = placeOf(lines, "## Outcome")?.start ?? lines.length;
    lines = [...lines.slice(0, at), ...added, ...lines.slice(at)];
  }
  return askWhyRaised(lines, lane).join("\n");
}

/**
 * Replaces what is under a heading, found as `parseWork` reads it, up to the next one, and adds the section at the
 * end where it is missing: a line of the same text in a plan, or in a fenced block, is the author's own and stays.
 */
export function replaceSection(text: string, heading: string, body: string[]): string {
  const lines = text.split(/\r?\n/);
  const place = placeOf(lines, heading);
  const section = [heading, "", ...body, ""];
  if (place === null) return `${lines.join("\n").trimEnd()}\n\n${section.join("\n")}`;
  return [...lines.slice(0, place.start), ...section, ...lines.slice(place.end)].join("\n");
}

export function isClosed(text: string): boolean {
  return parseWork(text).header.get("Status") === "closed";
}

// When a work was opened, closed and reopened, as `2026-12-15T10:32+01:00`: the day and the minute on the machine's
// clock, with its offset, so that two moments compare alike wherever each was written. A work opened before the plugin
// wrote moments holds a day there, which is no moment.
const MOMENT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})([+-])(\d{2}):(\d{2})$/;
const MINUTE = 60_000;
const two = (part: number): string => String(part).padStart(2, "0");

/** The moment of a date on this machine's clock, as `2026-12-15T10:32+01:00`. */
export function momentOf(now: Date): string {
  const offset = -now.getTimezoneOffset();
  const zone = `${offset < 0 ? "-" : "+"}${two(Math.floor(Math.abs(offset) / 60))}:${two(Math.abs(offset) % 60)}`;
  const day = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
  return `${day}T${two(now.getHours())}:${two(now.getMinutes())}${zone}`;
}

/** The time of a moment in milliseconds, or null for a text that is no moment of the calendar and the clock. */
export function momentTime(text: string): number | null {
  const match = MOMENT.exec(text);
  if (match === null) return null;
  const part = (at: number): number => Number(match[at]);
  const local = Date.UTC(part(1), part(2) - 1, part(3), part(4), part(5));
  const offset = (match[6] === "-" ? -1 : 1) * (part(7) * 60 + part(8));
  // A day or an hour that the calendar or the clock has not rolls over to another: read back, it differs.
  const back = new Date(local);
  const exists =
    back.getUTCFullYear() === part(1) &&
    back.getUTCMonth() === part(2) - 1 &&
    back.getUTCDate() === part(3) &&
    back.getUTCHours() === part(4) &&
    back.getUTCMinutes() === part(5);
  return exists && part(8) < 60 && Math.abs(offset) <= 14 * 60 ? local - offset * MINUTE : null;
}

/** A length of time as the work's file gives it, `27h 06m`: hours, which are not cut into days, and minutes. */
function durationOf(milliseconds: number): string {
  const minutes = Math.round(milliseconds / MINUTE);
  return `${Math.floor(minutes / 60)}h ${two(minutes % 60)}m`;
}

/** The milliseconds of a length of time as the work's file gives it, or null for what is none. */
function durationTime(text: string | undefined): number | null {
  const match = /^(\d+)h ([0-5]\d)m$/.exec(text ?? "");
  return match === null ? null : (Number(match[1]) * 60 + Number(match[2])) * MINUTE;
}

/**
 * How long the development took up to `ready`, the time that the commit which the person answered on became ready for
 * them: the stretch from the work's opening, or from its reopening added to what the close before counted. None where
 * the stretch has no known start or end, or ends before it starts, as after the clock was set back.
 */
function developmentOf(header: Map<string, string>, ready: number | null): string | null {
  const reopened = header.get("Reopened");
  const start = momentTime(reopened ?? header.get("Opened") ?? "");
  const earlier = reopened === undefined ? 0 : durationTime(header.get("Development"));
  if (start === null || earlier === null || ready === null || ready < start) return null;
  return durationOf(earlier + ready - start);
}

/** Edits the lines `- Key: value` under the title, and nothing from the first section on. */
function inHeader(text: string, edit: (header: string) => string): string {
  const whole = text.replaceAll("\r\n", "\n");
  const at = whole.search(/^## /m);
  return at === -1 ? edit(whole) : edit(whole.slice(0, at)) + whole.slice(at);
}

/** Puts an entry of the header after `Opened`, or after `Status` where there is none. */
function afterOpened(header: string, entries: string): string {
  const last = /^- Opened: .*$/m.test(header) ? /^- Opened: .*$/m : /^- Status: .*$/m;
  return header.replace(last, (entry) => `${entry}\n${entries}`);
}

/**
 * The file of a closed work that is worked on again: open, with the moment of its reopening. How long the development
 * took stays for the next close to add to, and what was verified stays until then.
 */
export function reopenWork(text: string, moment: string): string {
  return inHeader(text, (header) =>
    afterOpened(
      header.replace(/^- Status: .*$/m, "- Status: open").replace(/^- (?:Closed|Reopened): .*\n/gm, ""),
      `- Reopened: ${moment}`,
    ),
  );
}

/**
 * The file of a work that is closed: its status, the moment of the close, how long the development took up to `ready`,
 * the time that the commit which the person answered on became ready for them, and how it was verified.
 */
export function closeWork(text: string, verification: string[], moment: string, ready: number | null): string {
  const development = developmentOf(parseWork(text).header, ready);
  const entries = [`- Closed: ${moment}`, ...(development === null ? [] : [`- Development: ${development}`])];
  const closed = inHeader(text, (header) =>
    afterOpened(
      header.replace(/^- Status: .*$/m, "- Status: closed").replace(/^- (?:Closed|Reopened|Development): .*\n/gm, ""),
      entries.join("\n"),
    ),
  );
  return replaceSection(closed, "### Verification", verification);
}
