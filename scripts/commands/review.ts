// `honsha review` and `honsha review record`: the steps of a review that need no judgement. The first builds the pack
// that the reviewers read and says which to run; the second records a reviewer's answer and says what comes next. A
// round's state is kept in git's folder, never committed: the work's file receives its summary when the work closes.

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { git, mustGit, tryGit } from "../lib/git.ts";
import { PLUGIN_ROOT } from "../lib/paths.ts";
import { currentWork, projectAt, stateFolder, type Log } from "../lib/project.ts";
import {
  findingsLine,
  isReviewer,
  missingReports,
  parseReport,
  renderPack,
  REVIEWERS,
  reviewSection,
  ROUND_LIMIT,
  roundPassed,
  sensitiveReasons,
  type Reviewer,
  type Round,
} from "../lib/review.ts";
import { runVerify } from "../lib/verify.ts";
import { isClosed, parseWork, WORK_FOLDER } from "../lib/work.ts";

/** The work's files are left out of what is reviewed: they hold the author's account, which the reviewers do not read. */
const REVIEWED = [".", `:(exclude)${WORK_FOLDER}`];

const PACKED_SECTIONS = ["Intent", "Scope", "Acceptance criteria", "Plan"];

const slashes = (path: string): string => path.replaceAll("\\", "/");

function reviewFolder(root: string, work: string): string {
  return join(stateFolder(root), "review", work);
}

function roundFolder(root: string, work: string, round: number): string {
  return join(reviewFolder(root, work), `round-${round}`);
}

/** The rounds of a work's review, in order, each with the reports recorded in it. */
export function readRounds(root: string, work: string): Round[] {
  const folder = reviewFolder(root, work);
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .map((name) => Number(/^round-(\d+)$/.exec(name)?.[1] ?? 0))
    .filter((round) => round > 0 && existsSync(join(roundFolder(root, work, round), "meta.json")))
    .sort((one, other) => one - other)
    .map((round) => {
      const meta = JSON.parse(readFileSync(join(roundFolder(root, work, round), "meta.json"), "utf8")) as Omit<Round, "reports">;
      const reports: Round["reports"] = {};
      for (const reviewer of meta.reviewers) {
        const file = join(roundFolder(root, work, round), `${reviewer}.md`);
        if (existsSync(file)) reports[reviewer] = readFileSync(file, "utf8");
      }
      return { ...meta, reports };
    });
}

/** Whether two commits hold the same change, the work's files apart. */
function sameChange(root: string, one: string, other: string): boolean {
  return tryGit(root, "diff", "--quiet", one, other, "--", ...REVIEWED).ok;
}

function instructions(root: string, work: string, round: Round, reasons: string[], log: Log): void {
  const pack = slashes(join(roundFolder(root, work, round.round), "pack.md"));
  const missing = missingReports(round);
  log("");
  log(`Round ${round.round} of ${ROUND_LIMIT}, on commit ${round.head.slice(0, 7)}.`);
  if (reasons.length > 0) log(`Security is reviewed too: ${reasons.join("; ")}.`);
  log("");
  log(`Start ${missing.length === 1 ? "this agent" : "these agents together"}, each with this prompt and nothing more:`);
  for (const reviewer of missing) log(`  honsha:${reviewer}   Review pack: ${pack}`);
  log("");
  log("Then pipe each answer, whole and unchanged, to its command:");
  for (const reviewer of missing) log(`  honsha review record ${reviewer}`);
}

export interface ReviewOptions {
  /** The author's word that the change is sensitive, where no path shows it. */
  security: boolean;
  /** The person's word that a round beyond the limit may run. */
  extra: boolean;
  /** The author's answers to the last reports, for the reviewers of this round. */
  answers: string | null;
}

export function review(folder: string, options: ReviewOptions, log: Log): void {
  const { root, profile } = projectAt(folder);
  const work = currentWork(root);
  const parsed = parseWork(work.text);
  if (parsed.header.get("Lane") === "quick") {
    log("The quick lane has no review.");
    return;
  }
  if (isClosed(work.text)) throw new Error(`${work.path} is closed: \`honsha work reopen\` comes first`);
  const uncommitted = mustGit(root, "status", "--porcelain");
  if (uncommitted !== "") throw new Error(`the reviewers read a commit, and there are changes that are not committed:\n${uncommitted}`);

  const head = mustGit(root, "rev-parse", "HEAD");
  const base = git(root, "merge-base", profile.defaultBranch, "HEAD");
  if (base === null) throw new Error(`${profile.defaultBranch} is not a branch here, so the change has no base to be read from`);
  const files = mustGit(root, "diff", "--name-status", base, head, "--", ...REVIEWED);
  if (files === "") throw new Error(`there is nothing to review: the branch changes nothing outside ${WORK_FOLDER}/`);
  const paths = mustGit(root, "diff", "--name-only", base, head, "--", ...REVIEWED).split("\n");

  const rounds = readRounds(root, work.name);
  const last = rounds.at(-1);
  const reasons = sensitiveReasons(paths, profile.sensitivePaths);
  if (last !== undefined && sameChange(root, last.head, head)) {
    if (missingReports(last).length > 0) return instructions(root, work.name, last, reasons, log);
    if (roundPassed(last)) return log(`The review passed already on this change, in round ${last.round}. Go on to finish the work.`);
    throw new Error(`round ${last.round} failed, and the change is the same: correct what fails it and commit, then run this again`);
  }

  // A round whose reports were never all recorded was not run: the new one takes its place and its number.
  const complete = rounds.filter((round) => missingReports(round).length === 0);
  const earlier = complete.at(-1) ?? null;
  const number = (earlier?.round ?? 0) + 1;
  if (number > ROUND_LIMIT && !options.extra) {
    throw new Error(
      `${ROUND_LIMIT} rounds have failed. Stop and put it to the person, who chooses: one more round (\`honsha review --extra\`), ` +
        'a smaller change, an acceptance in their words (`honsha work close --accept "<their words>"`), or dropping the work',
    );
  }
  if (options.answers !== null && earlier === null) throw new Error("there is no report to answer yet: the first round takes no answers");

  // The reviewers cannot run anything, so the pack tells them what was run for them, on the commit that they read.
  if (!runVerify(root, profile.verify, log).passed) {
    throw new Error("the project's checks fail on this commit, and the reviewers read a change that passes them: correct it first");
  }

  const wanted = new Set<Reviewer>(["reviewer"]);
  if (options.security || reasons.length > 0 || rounds.some((round) => round.reviewers.includes("security-reviewer"))) {
    wanted.add("security-reviewer");
  }
  const round: Round = { round: number, head, reviewers: REVIEWERS.filter((reviewer) => wanted.has(reviewer)), reports: {} };
  if (options.security && reasons.length === 0) reasons.push("the author's word (`--security`)");
  else if (options.security) log("`--security` was not needed: the paths show a sensitive change by themselves.");

  const target = roundFolder(root, work.name, number);
  rmSync(target, { recursive: true, force: true });
  mkdirSync(target, { recursive: true });
  mustGit(root, "diff", `--output=${join(target, "diff.patch")}`, base, head, "--", ...REVIEWED);
  if (earlier !== null) mustGit(root, "diff", `--output=${join(target, "since.patch")}`, earlier.head, head, "--", ...REVIEWED);
  if (options.answers !== null) writeFileSync(join(target, "answers.md"), options.answers);
  writeFileSync(
    join(target, "pack.md"),
    renderPack({
      work: work.name,
      round: number,
      head,
      base,
      defaultBranch: profile.defaultBranch,
      reviewers: round.reviewers,
      folder: slashes(target),
      earlier: earlier === null ? null : { folder: slashes(roundFolder(root, work.name, earlier.round)), head: earlier.head, reviewers: earlier.reviewers },
      hasAnswers: options.answers !== null,
      securityReasons: round.reviewers.includes("security-reviewer") ? reasons : [],
      checks: profile.verify,
      commits: mustGit(root, "log", "--format=- %h %s", `${base}..${head}`),
      files,
      sections: PACKED_SECTIONS.map((heading) => [heading, (parsed.sections.get(heading) ?? []).join("\n")]),
      principles: readFileSync(join(PLUGIN_ROOT, "core", "first-principles.md"), "utf8"),
    }),
  );
  writeFileSync(join(target, "meta.json"), `${JSON.stringify({ round: number, head, reviewers: round.reviewers }, null, 2)}\n`);
  instructions(root, work.name, round, round.reviewers.includes("security-reviewer") ? reasons : [], log);
}

export function reviewRecord(folder: string, reviewer: string, answer: string, log: Log): void {
  const { root } = projectAt(folder);
  const work = currentWork(root);
  const round = readRounds(root, work.name).at(-1);
  if (round === undefined) throw new Error("no round is open: `honsha review` builds the pack first");
  if (!isReviewer(reviewer) || !round.reviewers.includes(reviewer)) {
    throw new Error(`round ${round.round} is read by ${round.reviewers.join(" and ")}, and "${reviewer}" is not among them`);
  }
  if (round.reports[reviewer] !== undefined) {
    throw new Error(`the ${reviewer}'s report of round ${round.round} is recorded already: a new report belongs to a new round`);
  }
  const report = parseReport(answer);
  if (!round.head.startsWith(report.commit)) {
    throw new Error(`the report is of commit ${report.commit}, and round ${round.round} is of ${round.head.slice(0, 7)}: it is not this round's`);
  }
  writeFileSync(join(roundFolder(root, work.name, round.round), `${reviewer}.md`), `${answer.replaceAll("\r\n", "\n").trim()}\n`);
  round.reports[reviewer] = answer;
  log(`recorded ${reviewer}: ${report.verdict}${findingsLine(report.findings)}`);
  if (report.graveBefore) log("It names a critical or high hole that was there before this change: tell the person now.");

  const missing = missingReports(round);
  if (missing.length > 0) return log(`Still to record in round ${round.round}: ${missing.join(", ")}.`);
  log("");
  if (roundPassed(round)) {
    log(`Round ${round.round} passed. Correct its low findings with the rest of the work, or list them under "Left over"; then finish the work.`);
  } else if (round.round >= ROUND_LIMIT) {
    log(`Round ${round.round} failed, and it was the last that you run by yourself. Stop and put it to the person, who chooses:`);
    log('one more round (`honsha review --extra`), a smaller change, an acceptance (`honsha work close --accept "<their words>"`),');
    log("or dropping the work.");
  } else {
    log(`Round ${round.round} failed. Correct in one go everything that fails it, commit, then run \`honsha review\` again.`);
    log("A finding that you hold to be wrong you answer, and do not set aside: `honsha review --answers`, with the answers on stdin.");
  }
}

export interface ReviewStanding {
  /** What stands between the work and its close, as lines for the author. */
  problems: string[];
  /** The body of the `Review` section of the work's file. */
  section(accepted: string | null, date: string): string[];
  /** Whether the only problem is a last round that failed, which the person's acceptance settles. */
  failedOnly: boolean;
}

/** Where a work's review stands for the commit that would be closed. */
export function reviewStanding(root: string, work: string, lane: string, head: string): ReviewStanding {
  if (lane === "quick") return { problems: [], failedOnly: false, section: () => ["None: the quick lane has no review."] };
  const rounds = readRounds(root, work);
  const last = rounds.at(-1);
  const standing = (problem: string | null, failedOnly = false): ReviewStanding => ({
    problems: problem === null ? [] : [problem],
    failedOnly,
    section: (accepted, date) => reviewSection(rounds, accepted, date, root),
  });
  if (last === undefined) return standing("the change has not been reviewed: run `honsha review`");
  if (!sameChange(root, last.head, head)) {
    return standing(`the change is not the one that round ${last.round} read (${last.head.slice(0, 7)}): run \`honsha review\` again`);
  }
  const missing = missingReports(last);
  if (missing.length > 0) return standing(`round ${last.round} of the review still lacks the report of the ${missing.join(" and the ")}`);
  if (!roundPassed(last)) return standing(`round ${last.round} of the review failed`, true);
  return standing(null);
}
