// The parts of a review that work on text alone: what a reviewer's report says, the pack that the reviewers read, and
// how the rounds are written down.

import { countFindings, findingsLine, type Report, reportText } from "../../base/findings.ts";
import { isObject } from "../../base/json.ts";
import { fencesIn, laidOut, replaceEverySection, type Section, sectionsOf } from "../../base/markdown.ts";
import type { Asked } from "../../base/module.ts";
import { isReadersKept, type ReadersKept } from "../../base/readers.ts";
import { linkLines, QUOTES } from "../../base/pack.ts";
import { asSection, oneLine, quoted, shownName, withoutFolders } from "../../base/text.ts";

/** At each so many rounds that fail in a row the author stops, and the person says how the change goes on. */
const STOPS_EACH = 3;

/**
 * Takes the fields of `git diff -z --name-status`, each name as git holds it. Git gives two names to `R` and `C` alone,
 * for a file that moved or was copied.
 */
export function filesShown(fields: string[]): string[] {
  const lines: string[] = [];
  for (let at = 0; at < fields.length;) {
    const status = fields[at] ?? "";
    const names = fields.slice(at + 1, at + (/^[RC]/.test(status) ? 3 : 2));
    lines.push([status, ...names.map(shownName)].join("\t"));
    at += 1 + names.length;
  }
  return lines;
}

/**
 * Throws what is wrong with the answer and nothing of what to do: the one who reads it is the reviewer, as its agent
 * ends.
 */
export function parseReport(answer: string): Report {
  const text = reportText(answer);
  const first = text.split("\n")[0] ?? "";
  const [, verdict, commit] = /^`?(pass|fail) ([0-9a-f]{7,40})`?$/.exec(first.trim()) ?? [];
  if ((verdict !== "pass" && verdict !== "fail") || commit === undefined) {
    throw new Error(
      `a report opens with \`pass <commit>\` or \`fail <commit>\`, and this one opens with "${first.slice(0, 80)}"`,
    );
  }
  const stray = strayHeading(text);
  if (stray !== null) {
    throw new Error(
      `"${stray.trim().slice(0, 80)}" opens no section of the report: each heading is one of the form's, at the start of its line and outside every fenced block. Where the form has "## ${UNSAID}", what concerns the security is under it alone, since it is kept off every commit`,
    );
  }
  const { findings, hasGravePreExisting, failing } = countFindings(text);
  const unmet = numbered(partOf(text, "Criteria")).some((each) => NOT_MET.test(each.text));
  const fails = failing ? "finding" : unmet ? "criterion" : null;
  const overruled = verdict === "pass" ? fails : null;
  return { verdict: overruled === null ? verdict : "fail", commit, findings, hasGravePreExisting, overruled };
}

interface Numbered {
  number: number;
  text: string;
}

function numbered(lines: string[]): Numbered[] {
  const items: Numbered[] = [];
  for (const line of lines) {
    const [mark, number] = /^(\d{1,9})[.)]\s+(?=\S)/.exec(line) ?? [];
    const last = items.at(-1);
    if (mark !== undefined) items.push({ number: Number(number), text: line.slice(mark.length) });
    else if (last !== undefined) last.text += `\n${line}`;
  }
  return items;
}

const NOT_MET = /^[*_`]*not met\b/i;
/** Only a mark may stand between the word and the evidence: "met in part" does not count as met. */
const MET = /^[*_`]*met[*_`]*(?:\s*[—–:]|\s+-\s|\.?$)/i;

interface Unverified {
  number: number;
  criterion: string;
  /** The reviewer's answer where `answered`, or else what kept the criterion from having one. */
  reason: string;
  answered: boolean;
}

export interface CriteriaStanding {
  /** Of all the criteria, verified or not. */
  total: number;
  unverified: Unverified[];
}

/**
 * A criterion is verified only where every answer to its number is `met` or `not met`: any other answer, none at all,
 * or a number that two criteria share, leaves it unverified. `folders` are those that `withoutFolders` takes off the
 * reason's paths.
 */
export function verifiedCriteria(report: string, criteria: string[], folders: string[]): CriteriaStanding {
  const asked = numbered(criteria);
  const answers = numbered(partOf(report, "Criteria"));
  const unverified = asked.flatMap(({ number, text }): Unverified[] => {
    const left = { number, criterion: oneLine(text) };
    if (asked.filter((each) => each.number === number).length > 1) {
      const reason = "another criterion has this number too, so no answer is known to be its own";
      return [{ ...left, reason, answered: false }];
    }
    const own = answers.filter((each) => each.number === number);
    if (own.length === 0) return [{ ...left, reason: "the report gives no answer", answered: false }];
    const open = own.find((answer) => !NOT_MET.test(answer.text) && !MET.test(answer.text));
    if (open === undefined) return [];
    return [{ ...left, reason: oneLine(withoutFolders(open.text, folders)), answered: true }];
  });
  return { total: asked.length, unverified };
}

export interface PackInput {
  name: string;
  round: number;
  head: string;
  base: string;
  /** The branch that the base was taken on: the default one, or origin's, as `origin/main`. */
  baseBranch: string;
  /** The language of the project's documents, one of which may receive what the reviewers leave open. */
  language: string;
  /** The round's folder, as an absolute path with forward slashes. */
  folder: string;
  /**
   * Null in the first round. `sameBase` says whether that round read the change from this round's base: only then is
   * there a patch of what changed since.
   */
  earlier: { folder: string; head: string; reviewers: string[]; sameBase: boolean } | null;
  /** Whether `honsha publish` sends the change out, as one commit with the first line of the request as its message. */
  publishes: boolean;
  /** Whether there is a patch of each commit, with its message. */
  commits: boolean;
  /** Why a reviewer that does not read every change reads this one, one line each. */
  reasons: string[];
  gates: string[];
  /** What the gates that run while the reviewers read hold the commit to, one line each. */
  meanwhile: string[];
  /** The files that hold the author's account, named because a reviewer would otherwise find and judge them. */
  account: string[];
  /** The files that the change touches, as `filesShown` gives them. */
  files: string[];
  symbolicLinks: string[];
  /** What the person wrote or approved, by heading. */
  sections: [string, string][];
  changedSinceApproval: Asked["changedSinceApproval"];
  cards: string[];
}

/**
 * Holds no account by the author of what the change does, and so no message of a commit, but where those go out with
 * the change.
 */
export function renderPack(input: PackInput): string {
  const { earlier, changedSinceApproval } = input;
  return [
    `# Review pack: ${input.name}, round ${input.round}`,
    "",
    QUOTES,
    `- Commit: ${input.head}`,
    `- Base: ${input.base}, on \`${input.baseBranch}\``,
    `- The language of your answer's text: \`${input.language}\`. Its headings, the words in square brackets and the reviewer's three answers to a criterion stay as the form gives them, in English.`,
    `- The whole change: \`${input.folder}/diff.patch\``,
    ...(input.publishes
      ? [
          "- The change goes out as one commit, and the first line of the request is its message: it has to be true of the whole change",
        ]
      : []),
    ...(input.commits
      ? [
          input.publishes
            ? `- What each commit of the change says and changes: \`${input.folder}/commits.patch\`. They are joined as the change goes out, but a branch that is pushed in its place sends each out as it is: read it for what a commit adds and a later one takes away`
            : `- Each commit of the change goes out as it is: \`${input.folder}/commits.patch\` holds what each one says and changes. Read it for what a commit adds and a later one takes away, which the whole change does not show and anyone who has the repository can read`,
        ]
      : []),
    ...(earlier === null
      ? []
      : [
          earlier.sameBase
            ? `- What changed since the last round, which read ${earlier.head}: \`${input.folder}/since.patch\``
            : `- The last round read ${earlier.head} from another base: no patch of what changed since is given, since it would hold what \`${input.baseBranch}\` brought in. Read the whole change again`,
          ...earlier.reviewers.map(
            (reviewer) => `- The last report of the ${reviewer}: \`${earlier.folder}/${reviewer}.md\``,
          ),
        ]),
    ...(input.gates.length > 0
      ? ["- What was run on this commit for you, when the pack was built:", ...input.gates.map((line) => `  - ${line}`)]
      : ["- Nothing was run on this commit for you before the pack was built"]),
    ...(input.meanwhile.length > 0
      ? [
          "- What runs on this commit while you read. You are not told how it ends, and need not guess: the round passes only where it passes too:",
          ...input.meanwhile.map((line) => `  - ${line}`),
        ]
      : ["- No check of the project's runs on this commit"]),
    "- The project's own rules and shape: `docs/project/`, and above all `docs/project/conventions.md`",
    ...input.account.map(
      (file) =>
        `- Not yours to read: \`${file}\`. What the person asked and approved is below, and the rest of it is the author's account, which is written after you`,
    ),
    ...input.reasons.map((reason) => `- ${reason}`),
    ...linkLines(input.symbolicLinks),
    "",
    "## Files",
    "",
    ...input.files.flatMap(quoted),
    "",
    "## The change, as the person asked for it and approved it",
    "",
    ...input.sections.flatMap(([heading, body]) => [`### ${heading}`, "", ...quoted(body.trim()), ""]),
    ...(changedSinceApproval === null
      ? []
      : [
          "### Changed since the plan was approved",
          "",
          `The plan was first approved in commit ${changedSinceApproval.commit}. Since then the sections above have changed: the`,
          "lines after `-` went, and those after `+` came. Where less is asked now than was approved, and the",
          "sections above do not give that as the person's decision, with its day, it is a finding.",
          "",
          ...changedSinceApproval.changes.flatMap(quoted),
          "",
        ]),
    ...input.cards.flatMap((card) => [asSection(card, "Card: "), ""]),
  ].join("\n");
}

export interface Checks {
  /** What stops the change, or null where it passed them. */
  problem: string | null;
  said: string[];
}

export const isChecks = (value: unknown): value is Checks =>
  isObject(value) &&
  (value.problem === null || typeof value.problem === "string") &&
  Array.isArray(value.said) &&
  value.said.every((line) => typeof line === "string");

export interface Round {
  round: number;
  head: string;
  /** A round stands only for the same change read from the same base. */
  base: string;
  reviewers: string[];
  /** What `markOf` gave of what was asked when the pack was built. */
  asked: string;
  /** What the host said of who reads the repository when the round was built, where it was asked. */
  readers?: ReadersKept;
  /** The reports recorded so far, by reviewer. */
  reports: Record<string, string>;
  /** Null until they ended, and for good where the reviewers failed the round before that. */
  checks: Checks | null;
}

/** What a round's `meta.json` holds: the reports and the end of the checks are files beside it. */
export type RoundRecord = Omit<Round, "reports" | "checks">;

const isCommit = (each: unknown): boolean => typeof each === "string" && /^[0-9a-f]{40,}$/.test(each);

/**
 * Every field is checked because the commands take the head and the base to git, and the reviewers to the names of
 * files.
 */
export function isRoundRecord(value: unknown, round: number): value is RoundRecord {
  if (!isObject(value)) return false;
  const { head, base, reviewers, asked, readers } = value;
  return (
    (readers === undefined || isReadersKept(readers)) &&
    value.round === round &&
    isCommit(head) &&
    isCommit(base) &&
    Array.isArray(reviewers) &&
    reviewers.length > 0 &&
    reviewers.every((each) => typeof each === "string" && /^[a-z][a-z-]*$/.test(each)) &&
    typeof asked === "string"
  );
}

export const missingReports = (round: Round): string[] =>
  round.reviewers.filter((reviewer) => round.reports[reviewer] === undefined);

export const reviewersPassed = (round: Round): boolean =>
  round.reviewers.every((reviewer) => {
    const report = round.reports[reviewer];
    return report !== undefined && parseReport(report).verdict === "pass";
  });

/** Where every reviewer answered and one of them failed the round, which no check can change. */
export const reviewersFailed = (round: Round): boolean => missingReports(round).length === 0 && !reviewersPassed(round);

/** Nothing more is waited for. */
export const isComplete = (round: Round): boolean =>
  reviewersFailed(round) || (missingReports(round).length === 0 && round.checks !== null);

export const roundPassed = (round: Round): boolean => round.checks?.problem === null && reviewersPassed(round);

/** The last rounds, where no other passed after the first of them. None while the last one still waits for something. */
export function failedInARow(rounds: Round[]): Round[] {
  const complete = rounds.filter(isComplete);
  return complete.at(-1) === rounds.at(-1) ? complete.slice(complete.findLastIndex(roundPassed) + 1) : [];
}

/** Nothing keeps the person's answer: the round that follows a stop is the sign of it, and the count goes on from there. */
export const isStop = (failed: Round[]): boolean => failed.length > 0 && failed.length % STOPS_EACH === 0;

function roundLine(round: Round, unverified: number): string {
  const verdicts = round.reviewers.map((reviewer) => {
    const text = round.reports[reviewer];
    if (text === undefined) return `${reviewer} not recorded`;
    const report = parseReport(text);
    const criteria =
      reviewer === "reviewer" && unverified > 0
        ? `, ${unverified} ${unverified === 1 ? "criterion" : "criteria"} not verified`
        : "";
    // The line is committed, so it does not count what is under the section that no commit holds.
    const { findings } = countFindings(replaceEverySection(text, UNSAID, "none"));
    return `${reviewer} ${report.verdict}${findingsLine(findings)}${criteria}`;
  });
  if (round.checks !== null && round.checks.problem !== null) verdicts.push("the checks failed");
  return `- Round ${round.round}, on ${round.head.slice(0, 7)}: ${verdicts.join("; ")}`;
}

const LEFT_OPEN = ["Findings", "Weak points"];

/** What a reviewer that is not the security's saw of it: it goes in no commit, whoever reads the repository. */
const UNSAID = "Security";

/** A title of any other form that speaks of the security: what is under it would be taken for the section before it. */
const LIKE_UNSAID = /^\s*(?:#.*\bsecurity\b.*|[*_]+[^*_]*\bsecurity\b[^*_]*[*_]+:?|security:?)\s*$/i;
const INDENTED_HEADING = /^\s+##\s/;

const isUnsaid = ({ heading }: Section): boolean => heading === UNSAID.toLowerCase();

/** The first line that was meant for a heading of the form and opens no section, or null where there is none. */
function strayHeading(report: string): string | null {
  const sections = sectionsOf(report);
  const outside = sections.flatMap((section) => {
    const lines = isUnsaid(section) ? section.lines.slice(1) : section.lines;
    const fences = fencesIn(lines);
    return lines.filter((_, at) => fences[at] === null);
  });
  const hidden = sections.some(isUnsaid) ? undefined : sectionsOf(report, true).find(isUnsaid)?.lines.at(0);
  return outside.find((line) => LIKE_UNSAID.test(line) || INDENTED_HEADING.test(line)) ?? hidden ?? null;
}

/** Null where the heading is not there. `inBlocks` takes one inside a fenced block too. */
function under(report: string, heading: string, inBlocks: boolean): string | null {
  const sections = sectionsOf(report, inBlocks).filter((section) => section.heading === heading.toLowerCase());
  return sections.length === 0 ? null : sections.flatMap(({ lines }) => lines.slice(1)).join("\n");
}

/**
 * None where the heading is missing or says "none". A heading inside a fenced block counts only where the report has it
 * nowhere else, so that a block that the reviewer forgot to close hides none.
 */
function partOf(report: string, heading: string): string[] {
  const body = (under(report, heading, false) ?? under(report, heading, true) ?? "").trim();
  return body === "" || /^none\.?$/i.test(body) ? [] : body.split("\n");
}

/** Counts the items of a list. Where the reviewer wrote in another form, the lines that hold something are counted. */
function countUnder(report: string, heading: string): number {
  const lines = partOf(report, heading).filter((line) => line.trim() !== "");
  const items = lines.filter((line) => /^\s*(?:[-*+]|\d{1,9}[.)])\s+\S/.test(line));
  return items.length > 0 ? items.length : lines.length;
}

export const leavesOpen = (report: string): boolean => LEFT_OPEN.some((heading) => partOf(report, heading).length > 0);
export const thereBefore = (report: string): number => countUnder(report, "There before");
export const seenOfSecurity = (report: string): number => countUnder(report, UNSAID);

/** From the plugin's folder in the folder of git that every worktree shares. */
export function keptReview(name: string, reviewer: string): string {
  return `review/${name}/${reviewer}-report.md`;
}

/** The reviewers whose words are kept off what is committed, and why. */
export interface Held {
  because: string;
  agents: string[];
}

/** The lines of a record that `left-open.ts` passes over as it reads one back. */
export const NOTHING_LEFT = "The last round left nothing open.";
export const LEFT_HEAD = "What the last round left open, in the reviewers' words:";

/** How the line goes on that says, after the reviewer's name, that something is not in the record. */
export const NOT_WRITTEN = {
  leftOpen: "what it left open is not written here",
  ofSecurity: "what it saw of the security goes in no commit",
};

/**
 * Where anyone may read the repository, what a security reviewer left open is a way in: the record says that there is
 * something, why it is not written and where the report is kept. `folders` are taken off the paths, since the record is
 * committed and a path of one machine has no place in it.
 */
export function reviewRecord(
  name: string,
  rounds: Round[],
  folders: string[] = [],
  held: Held | null = null,
  unverified = 0,
): string[] {
  const last = rounds.at(-1);
  if (last === undefined) return ["None."];
  // Quoted, so that nothing in a report is a heading of the file that holds the record.
  const open = last.reviewers.flatMap((reviewer) => {
    const report = last.reports[reviewer] ?? "";
    const notWritten = (what: string): string[] => [
      "",
      `**${reviewer}**: ${what}. Its report is kept on the machine that ended the change, in the plugin's folder inside git's own: \`${keptReview(name, reviewer)}\`.`,
    ];
    if (held !== null && held.agents.includes(reviewer)) {
      if ([...LEFT_OPEN, UNSAID].every((heading) => partOf(report, heading).length === 0)) return [];
      return notWritten(`${NOT_WRITTEN.leftOpen}, since ${held.because}`);
    }
    const written = LEFT_OPEN.flatMap((heading) => {
      const part = partOf(report, heading);
      if (part.length === 0) return [];
      // Laid out before it is quoted, since the project's format check reads the file.
      const lines = laidOut(part.join("\n"))
        .split("\n")
        .map((line) => `> ${withoutFolders(line, folders)}`.trimEnd());
      return ["", `**${reviewer}**, ${heading.toLowerCase()}:`, "", ...lines];
    });
    return seenOfSecurity(report) === 0 ? written : [...written, ...notWritten(NOT_WRITTEN.ofSecurity)];
  });
  return [
    ...rounds.map((round) => roundLine(round, round === last ? unverified : 0)),
    "",
    ...(open.length === 0 ? [NOTHING_LEFT] : [LEFT_HEAD, ...open]),
  ];
}
