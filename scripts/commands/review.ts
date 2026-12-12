// `honsha review` and `honsha review record`: the steps of a review that need no judgement. The first builds the pack
// that the reviewers read and says which to run; the second records the reviewers' answers and says what comes next,
// and the first records them too, where they are left kept. A round's state is kept in git's folder, never committed:
// the work's file receives its summary when the work closes.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CARDS, readCard } from "../lib/cards.ts";
import { git, mustGit, mustGitNames, tryGit } from "../lib/git.ts";
import { readRecord } from "../lib/json.ts";
import { PLUGIN_ROOT } from "../lib/paths.ts";
import type { Profile } from "../lib/profile.ts";
import {
  countFailedAlone,
  currentWork,
  failedAlone,
  loweredLane,
  projectAt,
  sinceApproval,
  stateFolder,
  workBase,
  type Log,
  type Project,
} from "../lib/project.ts";
import {
  filesShown,
  findingsLine,
  isReviewer,
  isRoundRecord,
  missingReports,
  parseReport,
  renderPack,
  reportText,
  REVIEWERS,
  reviewSection,
  ROUND_LIMIT,
  roundPassed,
  sensitiveReasons,
  type Reviewer,
  type Round,
} from "../lib/review.ts";
import {
  ASKED_SECTIONS,
  askedProblems,
  isClosed,
  isLane,
  LANES,
  nameOfBranch,
  parseWork,
  reviewedPaths,
} from "../lib/work.ts";
import { changedSince, passGates } from "./gates.ts";
import { packedScans, type Scan } from "./scans.ts";

const slashes = (path: string): string => path.replaceAll("\\", "/");

function reviewFolder(root: string, work: string): string {
  return join(stateFolder(root), "review", work);
}

function roundFolder(root: string, work: string, round: number): string {
  return join(reviewFolder(root, work), `round-${round}`);
}

/**
 * The rounds of a work's review, in order, each with the reports recorded in it. A round whose record cannot be read
 * stops every command that reads the rounds: its folder holds the reviewers' reports, and only the person decides to
 * take it away, after which `honsha review` builds the round again.
 */
export function readRounds(root: string, work: string): Round[] {
  const folder = reviewFolder(root, work);
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .map((name) => Number(/^round-(\d+)$/.exec(name)?.[1] ?? 0))
    .filter((round) => round > 0 && existsSync(join(roundFolder(root, work, round), "meta.json")))
    .toSorted((one, other) => one - other)
    .map((round) => {
      const target = roundFolder(root, work, round);
      const again =
        `It is the record of round ${round} of the review: once its folder, ${slashes(target)}, is taken away, ` +
        "`honsha review` builds the round again, and the reports recorded in it go with the folder. Stop and tell the " +
        "person, whose decision it is.";
      const { head, base, reviewers, asked } = readRecord(join(target, "meta.json"), again, (value) =>
        isRoundRecord(value, round),
      );
      const reports: Round["reports"] = {};
      for (const reviewer of reviewers) {
        const file = join(target, `${reviewer}.md`);
        if (existsSync(file)) reports[reviewer] = readFileSync(file, "utf8");
      }
      return { round, head, base, reviewers, asked, reports };
    });
}

/** Whether two commits hold the same change, the work's own file apart. */
function sameChange(root: string, work: string, one: string, other: string): boolean {
  return tryGit(root, "diff", "--quiet", one, other, "--", ...reviewedPaths(work)).ok;
}

/**
 * Whether a round read the change from this base: the same change read from another base is another change to its
 * reviewers, who are shown what lies between the two. A round built before rounds kept their base stands on its change.
 */
function sameBase(round: Round, base: string): boolean {
  return round.base === undefined || round.base === base;
}

/** The mark of what the work's file asks of the change: a round reads the change against it, so a new ask is a new round. */
function markOf(sections: [string, string][]): string {
  return createHash("sha256").update(JSON.stringify(sections)).digest("hex").slice(0, 16);
}

/** Why security is reviewed too. The script decides it, from what the author cannot word away: the paths and the lane. */
function securityReasons(paths: string[], profile: Profile, lane: string): string[] {
  const reasons = sensitiveReasons(paths, profile.sensitivePaths);
  if (lane === "planned") reasons.push("the planned lane, whose changes are always read for security");
  return reasons;
}

function noBase(defaultBranch: string): string {
  return `${defaultBranch} is not a branch here, so the change has no base to be read from`;
}

function instructions(root: string, work: string, round: Round, reasons: string[], log: Log): void {
  const pack = slashes(join(roundFolder(root, work, round.round), "pack.md"));
  const missing = missingReports(round);
  log("");
  log(`Round ${round.round}, on commit ${round.head.slice(0, 7)}.`);
  if (reasons.length > 0 && round.reviewers.includes("security-reviewer"))
    log(`Security is reviewed too: ${reasons.join("; ")}.`);
  log("");
  const one = missing.length === 1;
  log(`Start ${one ? "this agent, with" : "these agents together, each with"} this prompt and nothing more:`);
  for (const reviewer of missing) log(`  honsha:${reviewer}   Review pack: ${pack}`);
  log("");
  log("An answer is kept as its agent ends: you carry none. When they have ended, run `honsha review record`.");
}

/** Where a reviewer's answer is kept from the end of its agent until it is recorded. */
function keptAnswer(root: string, work: string, round: number, reviewer: Reviewer): string {
  return join(roundFolder(root, work, round), `${reviewer}.answer`);
}

/**
 * Keeps what a reviewer's agent answered, as the agent gives it, so that the author of the change never carries the
 * verdict on it. It gives what to tell the agent where the answer is not a report of the round, and null where the
 * answer is kept, where no round waits for this reviewer, or where an answer of this reviewer is kept already for the
 * round: the first is the one recorded, and a later one replaces nothing.
 */
export function reviewKeep(folder: string, reviewer: Reviewer, answer: string): string | null {
  const { root } = projectAt(folder);
  const work = nameOfBranch(git(root, "branch", "--show-current") ?? "");
  const round = work === null ? undefined : readRounds(root, work).at(-1);
  if (work === null || round === undefined) return null;
  if (!round.reviewers.includes(reviewer) || round.reports[reviewer] !== undefined) return null;
  const file = keptAnswer(root, work, round.round, reviewer);
  if (existsSync(file)) return null;
  try {
    const { commit } = parseReport(answer);
    if (!round.head.startsWith(commit))
      return `Your report names commit ${commit}, and the pack names ${round.head.slice(0, 7)}. Answer again, in the form that your instructions give.`;
  } catch (error) {
    return `${error instanceof Error ? error.message : String(error)}. Answer again, in the form that your instructions give, with nothing before its first line.`;
  }
  writeFileSync(file, answer);
  return null;
}

/** Records each answer that is kept for a round, as its agent gave it, and takes its file away once it is recorded. */
function recordKept(project: Project, work: string, round: Round, log: Log): void {
  for (const reviewer of missingReports(round)) {
    const file = keptAnswer(project.root, work, round.round, reviewer);
    if (!existsSync(file)) continue;
    recordAnswer(project, work, round, reviewer, readFileSync(file, "utf8"), log);
    rmSync(file);
  }
}

/** `honsha review record`: records the answers that were kept as the reviewers ended, and says what comes next. */
export function reviewRecordKept(folder: string, log: Log): void {
  const project = projectAt(folder);
  const { root } = project;
  const work = currentWork(root);
  const round = readRounds(root, work.name).at(-1);
  if (round === undefined) throw new Error("no round is open: `honsha review` builds the pack first");
  const missing = missingReports(round);
  if (missing.length === 0)
    throw new Error(`round ${round.round} is recorded already: a new report belongs to a new round`);
  if (!missing.some((reviewer) => existsSync(keptAnswer(root, work.name, round.round, reviewer)))) {
    throw new Error(
      `no answer is kept for round ${round.round}: start ${missing.map((reviewer) => `honsha:${reviewer}`).join(" and ")} with the prompt that \`honsha review\` prints and nothing more, and run this when the agent has ended`,
    );
  }
  recordKept(project, work.name, round, log);
  whatNext(project, round, log);
}

/** It takes no option: there is one way to have a change reviewed, and none to make a review lighter. */
export function review(folder: string, log: Log, scan?: Scan): void {
  const { root, profile } = projectAt(folder);
  const work = currentWork(root);
  const parsed = parseWork(work.text);
  const lane = parsed.header.get("Lane") ?? "";
  // The line is read as it is written: a lane with words after it would otherwise pass for none of the three.
  if (!isLane(lane))
    throw new Error(`${work.path}: "Lane" must be ${LANES.join(", ")}, alone on its line: it is "${lane}"`);
  // Taken once, and handed to everything here that reads the change.
  const taken = workBase(root, profile.defaultBranch);
  // Before the lane is taken at its word: a smaller one would have a lighter review, or none.
  const lowered = loweredLane(root, taken.commit, work);
  if (lowered !== null) throw new Error(lowered);
  if (lane === "quick") {
    log("The quick lane has no review.");
    return;
  }
  if (isClosed(work.text)) throw new Error(`${work.path} is closed: \`honsha work reopen\` comes first`);
  const lacking = askedProblems(work.text);
  if (lacking.length > 0) {
    throw new Error(
      `the reviewers read the change against what the person asked and approved, and ${work.path} lacks it:\n${lacking.join("\n")}`,
    );
  }
  const uncommitted = mustGit(root, "status", "--porcelain");
  if (uncommitted !== "")
    throw new Error(`the reviewers read a commit, and there are changes that are not committed:\n${uncommitted}`);

  if (taken.line !== null) log(taken.line);
  const head = mustGit(root, "rev-parse", "HEAD");
  const base = taken.commit;
  if (base === null) throw new Error(noBase(profile.defaultBranch));
  // The names as git holds them, each shown then as the plugin quotes a name: git's own quoting is not the plugin's.
  const files = filesShown(mustGitNames(root, "diff", "--name-status", base, head, "--", ...reviewedPaths(work.name)));
  if (files.length === 0)
    throw new Error(`there is nothing to review: the branch changes nothing but ${work.path}, the work's own file`);
  const paths = changedSince(root, work.name, base, head);
  const sections = ASKED_SECTIONS.map((heading): [string, string] => [
    heading,
    (parsed.sections.get(heading) ?? []).join("\n").trim(),
  ]);
  const asked = markOf(sections);

  const rounds = readRounds(root, work.name);
  const last = rounds.at(-1);
  // What the reviewers answered is recorded before anything is decided from the rounds: whether one stands, the number
  // of the next, the limit of rounds that fail. An answer left kept would count in none of them.
  if (last !== undefined) recordKept({ root, profile }, work.name, last, log);
  const reasons = securityReasons(paths, profile, lane);
  const wanted = new Set<Reviewer>(["reviewer"]);
  if (reasons.length > 0 || rounds.some((round) => round.reviewers.includes("security-reviewer")))
    wanted.add("security-reviewer");
  // A round stands for this commit where it read the same change from the same base, with every reviewer that the
  // change calls for now.
  const stands =
    last !== undefined &&
    sameChange(root, work.name, last.head, head) &&
    sameBase(last, base) &&
    [...wanted].every((reviewer) => last.reviewers.includes(reviewer));
  if (last !== undefined && stands) {
    const complete = missingReports(last).length === 0;
    if (complete && roundPassed(last))
      return log(`The review passed already on this change, in round ${last.round}. Go on to finish the work.`);
    // What the person decided about a finding is written in the work's file, and the next round reads the change against it.
    if (last.asked === undefined || last.asked === asked) {
      if (!complete) return instructions(root, work.name, last, reasons, log);
      // The limit holds here too: the round may have failed just now, with an answer that was kept until this run.
      if (failedAlone(root) >= ROUND_LIMIT) throw new Error(`round ${last.round} failed. ${STOP}`);
      throw new Error(
        `round ${last.round} failed, and neither the change nor what the work's file asks of it is different: correct what fails it and commit, then run this again`,
      );
    }
  }

  // A round that holds a report is kept, and the new one takes the next number; one that holds none was not run, and
  // the new one takes its place and its number. What changed is read from the last round that is complete.
  const complete = rounds.filter((round) => missingReports(round).length === 0);
  const earlier = complete.at(-1) ?? null;
  const answered = rounds.filter((round) => missingReports(round).length < round.reviewers.length);
  const number = (answered.at(-1)?.round ?? 0) + 1;
  if (failedAlone(root) >= ROUND_LIMIT) throw new Error(STOP);

  // Nobody reads a change that fails a gate. The reviewers cannot run anything, so the pack tells them what the gates
  // ran for them, on the commit that they read.
  const change = { work: work.name, base };
  const { secrets, dependencies, coverage } = passGates({ root, profile }, "review", change, log, scan);

  const round: Round = {
    round: number,
    head,
    base,
    reviewers: REVIEWERS.filter((reviewer) => wanted.has(reviewer)),
    asked,
    reports: {},
  };
  if (wanted.has("security-reviewer") && reasons.length === 0)
    reasons.push("an earlier round of this work, which was read for security");

  const target = roundFolder(root, work.name, number);
  rmSync(target, { recursive: true, force: true });
  mkdirSync(target, { recursive: true });
  // A patch as git itself writes one, whatever the person's own git is set to show a diff with: the reviewers read
  // this file, and a tool's own form or the signs of colours are not what they are told to read.
  const patch = (file: string, from: string): string =>
    mustGit(
      root,
      "diff",
      "--no-ext-diff",
      "--no-color",
      `--output=${join(target, file)}`,
      from,
      head,
      "--",
      ...reviewedPaths(work.name),
    );
  patch("diff.patch", base);
  if (earlier !== null) patch("since.patch", earlier.head);
  writeFileSync(
    join(target, "pack.md"),
    renderPack({
      work: work.name,
      round: number,
      head,
      base,
      baseBranch: taken.branch,
      language: profile.language,
      reviewers: round.reviewers,
      folder: slashes(target),
      earlier:
        earlier === null
          ? null
          : {
              folder: slashes(roundFolder(root, work.name, earlier.round)),
              head: earlier.head,
              reviewers: earlier.reviewers,
            },
      securityReasons: reasons,
      checks: profile.verify,
      scans: packedScans(secrets, dependencies),
      measures: coverage?.packed ?? [],
      files,
      sections,
      changed: sinceApproval(root, base, work),
      principles: readFileSync(join(PLUGIN_ROOT, "core", "first-principles.md"), "utf8"),
      cards: CARDS.filter((card) => card !== "security" || wanted.has("security-reviewer")).map((card) =>
        readCard(card),
      ),
    }),
  );
  writeFileSync(
    join(target, "meta.json"),
    `${JSON.stringify({ round: number, head, base, reviewers: round.reviewers, asked }, null, 2)}\n`,
  );
  instructions(root, work.name, round, reasons, log);
}

const STOP =
  `${ROUND_LIMIT} rounds have failed since the person last wrote. Stop here: give them the findings that still fail, in the ` +
  "reviewers' words, and what you recommend. The next round runs after their answer";

/** Records one reviewer's answer, as `honsha review record` records each that is kept, and says what comes next. */
export function reviewRecord(folder: string, reviewer: string, answer: string, log: Log): void {
  const project = projectAt(folder);
  const work = currentWork(project.root);
  const round = readRounds(project.root, work.name).at(-1);
  if (round === undefined) throw new Error("no round is open: `honsha review` builds the pack first");
  recordAnswer(project, work.name, round, reviewer, answer, log);
  whatNext(project, round, log);
}

/** Whether a round holds a recorded report that fails it. */
function failedSoFar(round: Round): boolean {
  return round.reviewers.some((reviewer) => {
    const report = round.reports[reviewer];
    return report !== undefined && parseReport(report).verdict === "fail";
  });
}

/**
 * Records a reviewer's answer in its round, and says what it holds. A round counts once among those failed since the
 * person last wrote, at its first report that fails it, so that one that is never complete counts as well.
 */
function recordAnswer(
  { root, profile }: Project,
  work: string,
  round: Round,
  reviewer: string,
  answer: string,
  log: Log,
): void {
  if (!isReviewer(reviewer) || !round.reviewers.includes(reviewer)) {
    throw new Error(
      `round ${round.round} is read by ${round.reviewers.join(" and ")}, and "${reviewer}" is not among them`,
    );
  }
  if (round.reports[reviewer] !== undefined) {
    throw new Error(
      `the ${reviewer}'s report of round ${round.round} is recorded already: a new report belongs to a new round`,
    );
  }
  const report = parseReport(answer);
  if (!round.head.startsWith(report.commit)) {
    throw new Error(
      `the report is of commit ${report.commit}, and round ${round.round} is of ${round.head.slice(0, 7)}: it is not this round's`,
    );
  }
  const failedBefore = failedSoFar(round);
  writeFileSync(join(roundFolder(root, work, round.round), `${reviewer}.md`), reportText(answer));
  round.reports[reviewer] = reportText(answer);
  if (report.verdict === "fail" && !failedBefore) countFailedAlone(root);
  log(`recorded ${reviewer}: ${report.verdict}${findingsLine(report.findings)}`);
  if (report.overruled)
    log(
      "It says `pass` and names a finding of medium severity or more in the change: the finding counts, and it fails.",
    );
  if (report.graveBefore)
    log("It names a critical or high hole that was there before this change: tell the person now.");
  // The close keeps the security reviewer's words out of the work's file; the author writes the rest of that file.
  const guarded = profile.public && round.reviewers.includes("security-reviewer");
  if (guarded && reviewer === "security-reviewer") {
    // What a work corrects is published with its correction; what it leaves open would be published alone.
    log(
      "Anyone can read this repository (`public` in `honsha.json`). What the security reviewer found, and this work does not correct, is written in no committed file,",
    );
    log(
      "the work's file and a lesson included, and in no commit's message: tell it to the person in the session alone. Where the work's file must speak of it, of what",
    );
    log(
      "the person decided about it too, name it by its round and its number. A finding that the work corrects is told by its correction, its test and its lesson, as any other.",
    );
  }
}

/** Says what comes next in a round whose kept answers are recorded: who is still to come, or how the round ended. */
function whatNext({ root, profile }: Project, round: Round, log: Log): void {
  const missing = missingReports(round);
  if (missing.length > 0) {
    return log(
      `Still to come in round ${round.round}: ${missing.join(", ")}. Start it as \`honsha review\` says, then run \`honsha review record\` again.`,
    );
  }
  const guarded = profile.public && round.reviewers.includes("security-reviewer");
  log("");
  if (roundPassed(round)) {
    log(`Round ${round.round} passed. Go on to finish the work.`);
    log(
      guarded
        ? "What it left open is copied into the work's file when the work closes, of the security reviewer's the count alone. A change of the code now is read by"
        : "What it left open is copied into the work's file when the work closes. A change of the code now is read by",
    );
    log("another round: correct a low finding only where that is worth it.");
  } else if (failedAlone(root) >= ROUND_LIMIT) {
    log(`Round ${round.round} failed. ${STOP}.`);
  } else {
    log(
      `Round ${round.round} failed. Correct in one go everything that fails it, commit, then run \`honsha review\` again.`,
    );
    log("A finding that you hold to be wrong you do not set aside: show it in the change, with a test that proves the");
    log("behaviour or a comment where a reader would stumble as the reviewer did, and the next round judges that.");
    log(
      "Where the cause of a finding could come back, write the lesson now (`honsha lesson add`): the next round reads it.",
    );
  }
}

export interface ReviewStanding {
  /** What stands between the work and its close, as lines for the author. */
  problems: string[];
  /** The body of the `Review` section of the work's file. */
  section: string[];
}

/**
 * Where a work's review stands for the commit that would be closed, its change read from `base`, as `workBase` gives
 * it. Where there is no base, that is missing in every lane. Only a passed review closes a work.
 */
export function reviewStanding(
  { root, profile }: Project,
  work: string,
  lane: string,
  head: string,
  base: string | null,
): ReviewStanding {
  const paths = base === null ? [] : changedSince(root, work, base, head);
  const unbased = base === null ? [noBase(profile.defaultBranch)] : [];
  const rounds = readRounds(root, work);
  if (lane === "quick") {
    // The lane with no review is not a way around the review of what always has one, nor out of one that began.
    const reasons = sensitiveReasons(paths, profile.sensitivePaths);
    const problems = reasons.map(
      (reason) =>
        `the quick lane has no review, and the change touches ${reason}: raise the lane with \`honsha work lane planned\`, and go on from its plan`,
    );
    problems.push(...unbased);
    if (rounds.length > 0)
      problems.push("the work's review has begun, and a lane is never made smaller: set `Lane` back to what it was");
    return { problems, section: ["None: the quick lane has no review."] };
  }
  const last = rounds.at(-1);
  const standing = (problem: string | null): ReviewStanding => ({
    problems: [...unbased, ...(problem === null ? [] : [problem])],
    section: reviewSection(rounds, root, profile.public),
  });
  if (last === undefined) return standing("the change has not been reviewed: run `honsha review`");
  if (!sameChange(root, work, last.head, head)) {
    return standing(
      `the change is not the one that round ${last.round} read (${last.head.slice(0, 7)}): run \`honsha review\` again`,
    );
  }
  if (base !== null && !sameBase(last, base)) {
    return standing(
      `round ${last.round} read the change from ${last.base?.slice(0, 7)}, and it is read from ${base.slice(0, 7)} now: run \`honsha review\` again`,
    );
  }
  if (securityReasons(paths, profile, lane).length > 0 && !last.reviewers.includes("security-reviewer")) {
    return standing(
      `round ${last.round} was not read for security, and the change is now: run \`honsha review\` again`,
    );
  }
  const missing = missingReports(last);
  if (missing.length > 0)
    return standing(`round ${last.round} of the review still lacks the report of the ${missing.join(" and the ")}`);
  if (!roundPassed(last))
    return standing(`round ${last.round} of the review failed: correct what fails it, and run \`honsha review\` again`);
  return standing(null);
}
