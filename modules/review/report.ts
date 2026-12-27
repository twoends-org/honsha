// The parts of a review that work on text alone: what a reviewer's report says, the pack that the reviewers read, and
// how the rounds are written down.

import { countFindings, findingsLine, type Report, reportText } from "../../base/findings.ts";
import { isObject } from "../../base/json.ts";
import { fencesIn, laidOut } from "../../base/markdown.ts";
import { isReadersKept, type ReadersKept } from "../../base/readers.ts";
import { asSection, oneLine, shownName, withoutFolders } from "../../base/text.ts";

/** How many rounds fail in a row before the author is told to look at the approach, and not at the findings alone. */
export const RETHINK_AFTER = 3;

/**
 * The lines of the files that a change touches, from the fields of `git diff -z --name-status`, each name as git holds
 * it: a status and one name, or two for a file that moved or was copied, each shown as the plugin quotes a name. Git
 * gives two names to `R` and `C` alone.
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
 * Reads a reviewer's answer. Its first line is the verdict; a finding is a numbered line that opens with its severity.
 * What it throws says what is wrong with the answer and nothing of what to do: the one who reads it is the reviewer,
 * as its agent ends.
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
  const { findings, graveBefore, failing } = countFindings(text);
  const unmet = numbered(partOf(text, "Criteria")).some((each) => NOT_MET.test(each.text));
  const fails = failing ? "finding" : unmet ? "criterion" : null;
  const overruled = verdict === "pass" ? fails : null;
  return { verdict: overruled === null ? verdict : "fail", commit, findings, graveBefore, overruled };
}

/** A numbered item of a list: its number, and its text with the lines that go on with it. */
interface Numbered {
  number: number;
  text: string;
}

/** The numbered items that open at the start of a line, each with every line up to the next one. */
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

/** How an answer opens that calls its criterion not met. */
const NOT_MET = /^[*_`]*not met\b/i;
/** How one opens that calls it met, with nothing but a mark between the word and the evidence: "met in part" is none. */
const MET = /^[*_`]*met[*_`]*(?:\s*[—–:]|\s+-\s|\.?$)/i;

/** A criterion that a review did not verify, and why, each on one line. */
interface Unverified {
  number: number;
  criterion: string;
  /** The reviewer's answer where `answered`, or else what kept the criterion from having one. */
  reason: string;
  answered: boolean;
}

/** The criteria of a change against a reviewer's report: how many they are, and those that it did not verify. */
export interface CriteriaStanding {
  count: number;
  unverified: Unverified[];
}

/**
 * What a reviewer's report leaves unverified of the criteria, given as the lines that hold them.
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
  return { count: asked.length, unverified };
}

export interface PackInput {
  /** What the change is called. */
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
   * The folder of the round before, the same way, or null in the first round. `sameBase` says whether that round read
   * the change from this round's base: only then is there a patch of what changed since.
   */
  earlier: { folder: string; head: string; reviewers: string[]; sameBase: boolean } | null;
  /** Whether `honsha publish` sends the change out, as one commit with the first line of the request as its message. */
  publishes: boolean;
  /** Whether there is a patch of each commit, with its message: where no work holds them, and none joins them as they go out. */
  commits: boolean;
  /** Why a reviewer that does not read every change reads this one, one line each: "Read for security because of …". */
  reasons: string[];
  /** What the gates found on the commit when the pack was built, one line each. */
  gates: string[];
  /** What the gates that run while the reviewers read hold the commit to, one line each. */
  meanwhile: string[];
  /** The files that hold the author's account, which no reviewer reads. */
  account: string[];
  /** The files that the change touches, as `filesShown` gives them. */
  files: string[];
  /** What the person wrote or approved, by heading. */
  sections: [string, string][];
  /** What is asked now and was not when the person approved it, or null where it is the same. */
  since: { commit: string; changes: string[] } | null;
  /** The texts of the cards that the change is held against. */
  cards: string[];
}

/**
 * The one file that a reviewer starts from. It holds no account by the author of what the change does, and so not the
 * messages of the commits either, but where they go out with the change.
 */
export function renderPack(input: PackInput): string {
  const { earlier, since } = input;
  return [
    `# Review pack: ${input.name}, round ${input.round}`,
    "",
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
    "",
    "## Files",
    "",
    ...input.files,
    "",
    "## The change, as the person asked for it and approved it",
    "",
    ...input.sections.flatMap(([heading, body]) => [`### ${heading}`, "", body.trim(), ""]),
    ...(since === null
      ? []
      : [
          "### Changed since the plan was approved",
          "",
          `The plan was first approved in commit ${since.commit}. Since then the sections above have changed: the`,
          "lines after `-` went, and those after `+` came. Where less is asked now than was approved, and the",
          "sections above do not give that as the person's decision, with its day, it is a finding.",
          "",
          "```",
          ...since.changes,
          "```",
          "",
        ]),
    ...input.cards.flatMap((card) => [asSection(card, "Card: "), ""]),
  ].join("\n");
}

/** How the gates that run while the reviewers read ended on a round's commit. */
export interface Checks {
  /** What stops the change, or null where it passed them. */
  problem: string | null;
  /** What they said as they ran, one line each. */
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
  /**
   * The commit that the round read the change from: it stands only for the same change read from the same base.
   */
  base: string;
  reviewers: string[];
  /** The mark of what was asked when the pack was built: a round reads the change against that. */
  asked: string;
  /** What the host said of who reads the repository when the round was built, where it was asked: `heldBecause`. */
  readers?: ReadersKept;
  /** The reports recorded so far, by reviewer. */
  reports: Record<string, string>;
  /** Null until they ended. */
  checks: Checks | null;
}

/** What a round's `meta.json` holds: the reports and the end of the checks are files beside it. */
export type RoundRecord = Omit<Round, "reports" | "checks">;

const isCommit = (each: unknown): boolean => typeof each === "string" && /^[0-9a-f]{40,}$/.test(each);

/**
 * Whether a round's `meta.json` holds what the plugin writes there, for the round of this number. The commands take its head and its base to git, and its reviewers to the names of files.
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

/** Whether nothing of a round is still to come: every reviewer answered, and the checks ended. */
export const isComplete = (round: Round): boolean => missingReports(round).length === 0 && round.checks !== null;

/** Whether every reviewer of a round answered and passed the change. */
export const reviewersPassed = (round: Round): boolean =>
  round.reviewers.every((reviewer) => {
    const report = round.reports[reviewer];
    return report !== undefined && parseReport(report).verdict === "pass";
  });

/** Whether every reviewer of a round passed the change, and its commit passed the checks. */
export const roundPassed = (round: Round): boolean => round.checks?.problem === null && reviewersPassed(round);

/** `unverified` is how many criteria the round's reviewer did not verify, where that is to be said. */
function roundLine(round: Round, unverified: number): string {
  const verdicts = round.reviewers.map((reviewer) => {
    const text = round.reports[reviewer];
    if (text === undefined) return `${reviewer} not recorded`;
    const report = parseReport(text);
    const criteria =
      reviewer === "reviewer" && unverified > 0
        ? `, ${unverified} ${unverified === 1 ? "criterion" : "criteria"} not verified`
        : "";
    return `${reviewer} ${report.verdict}${findingsLine(report.findings)}${criteria}`;
  });
  if (round.checks !== null && round.checks.problem !== null) verdicts.push("the checks failed");
  return `- Round ${round.round}, on ${round.head.slice(0, 7)}: ${verdicts.join("; ")}`;
}

/** The parts of a report that outlive the review: what it found and did not see corrected. */
const LEFT_OPEN = ["Findings", "Weak points"];

/** The lines under a heading, up to the next one, or null where it is not there. A line that is `quoted` is no heading. */
function under(lines: string[], heading: string, quoted: boolean[]): string[] | null {
  const start = lines.findIndex(
    (line, at) => quoted[at] !== true && line.trim().toLowerCase() === `## ${heading.toLowerCase()}`,
  );
  if (start < 0) return null;
  const end = lines.findIndex((line, at) => at > start && quoted[at] !== true && line.startsWith("## "));
  return lines.slice(start + 1, end < 0 ? undefined : end);
}

/**
 * The lines under one heading of a report, or none where the heading is missing or says "none". One inside a fenced block is
 * no heading, but where the report has it nowhere else: a block that its reviewer forgot to close hides none.
 */
function partOf(report: string, heading: string): string[] {
  const lines = report.replaceAll("\r\n", "\n").split("\n");
  const quoted = fencesIn(lines).map((fence) => fence !== null);
  const body = (under(lines, heading, quoted) ?? under(lines, heading, []) ?? []).join("\n").trim();
  return body === "" || /^none\.?$/i.test(body) ? [] : body.split("\n");
}

/**
 * How many things a security reviewer's report names under "There before": what was there before the change, which is
 * no finding of it. Each is one line of a list; where the reviewer wrote them in another form, the lines that
 * hold something are counted.
 */
export function thereBefore(report: string): number {
  const lines = partOf(report, "There before").filter((line) => line.trim() !== "");
  const items = lines.filter((line) => /^\s*(?:[-*+]|\d{1,9}[.)])\s+\S/.test(line));
  return items.length > 0 ? items.length : lines.length;
}

/**
 * Where the end of a change keeps a reviewer's last report, from the plugin's folder in git's own folder, the one that every
 * worktree shares: the rounds themselves are in the worktree's, and go with it. `keptReport` does the same for an
 * assessment.
 */
export function keptReview(name: string, reviewer: string): string {
  return `review/${name}/${reviewer}-report.md`;
}

/** The reviewers whose words are kept off what is committed, why, and where the report of each is kept. */
export interface Held {
  because: string;
  agents: string[];
  kept(reviewer: string): string;
}

/** The lines of a record that `left-open.ts` passes over as it reads one back. */
export const NOTHING_LEFT = "The last round left nothing open.";
export const LEFT_HEAD = "What the last round left open, in the reviewers' words:";

/**
 * The lines that record a review: every round in one line, and what the last round left open in the reviewers' words.
 * `folders` are those that a reviewer may have written before a path (`withoutFolders`): the record is committed, and
 * a path of one machine has no place in it. Where anyone can read the repository, or may, what a reviewer of its
 * security left open is a way in for whoever reads it: the record says that there is something, why it is not written
 * and the place of the kept report. `unverified` is how many criteria the last round did not verify.
 */
export function reviewRecord(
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
    if (held !== null && held.agents.includes(reviewer)) {
      if (LEFT_OPEN.every((heading) => partOf(report, heading).length === 0)) return [];
      return [
        "",
        `**${reviewer}**: what it left open is not written here, since ${held.because}. Its report is kept on the machine that ended the change, in the plugin's folder inside git's own: \`${held.kept(reviewer)}\`.`,
      ];
    }
    return LEFT_OPEN.flatMap((heading) => {
      const part = partOf(report, heading);
      if (part.length === 0) return [];
      // Laid out before it is quoted, as an assessor's report is: the project's format check reads the file.
      const quoted = laidOut(part.join("\n"))
        .split("\n")
        .map((line) => `> ${withoutFolders(line, folders)}`.trimEnd());
      return ["", `**${reviewer}**, ${heading.toLowerCase()}:`, "", ...quoted];
    });
  });
  return [
    ...rounds.map((round) => roundLine(round, round === last ? unverified : 0)),
    "",
    ...(open.length === 0 ? [NOTHING_LEFT] : [LEFT_HEAD, ...open]),
  ];
}
