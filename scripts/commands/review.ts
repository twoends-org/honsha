// `honsha review` and `honsha review record`: the steps of a review that need no judgement. The first builds the pack
// that the reviewers read and says which to run; the second records a reviewer's answer and says what comes next. A
// round's state is kept in git's folder, never committed: the work's file receives its summary when the work closes.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CARDS, readCard } from "../lib/cards.ts";
import { git, mustGit, tryGit } from "../lib/git.ts";
import { PLUGIN_ROOT, PROFILE_FILE } from "../lib/paths.ts";
import type { Profile } from "../lib/profile.ts";
import {
  countFailedAlone,
  currentWork,
  failedAlone,
  loweredLane,
  projectAt,
  sinceApproval,
  stateFolder,
  type Log,
  type Project,
} from "../lib/project.ts";
import {
  findingsLine,
  isReviewer,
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
  REVIEWED,
  WORK_FOLDER,
} from "../lib/work.ts";
import { verifyAfresh, workCoverage } from "./measures.ts";
import { packedScans, workDependencies, workSecrets, type Scan } from "./scans.ts";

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
    .toSorted((one, other) => one - other)
    .map((round) => {
      const meta = JSON.parse(readFileSync(join(roundFolder(root, work, round), "meta.json"), "utf8")) as Omit<
        Round,
        "reports"
      >;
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

/** The mark of what the work's file asks of the change: a round reads the change against it, so a new ask is a new round. */
function markOf(sections: [string, string][]): string {
  return createHash("sha256").update(JSON.stringify(sections)).digest("hex").slice(0, 16);
}

/**
 * The files that a work's branch changes, the work's files apart, or null where the default branch gives no base. A
 * file that moved counts at both its places, so that one taken out of a sensitive path is seen. The profile counts
 * only where the base holds one: the work that makes a project join brings a profile, and changes none.
 */
export function changedPaths(root: string, defaultBranch: string, head: string): string[] | null {
  const base = git(root, "merge-base", defaultBranch, head);
  if (base === null) return null;
  const paths = mustGit(root, "diff", "--name-only", "--no-renames", base, head, "--", ...REVIEWED);
  const joining = !tryGit(root, "cat-file", "-e", `${base}:${PROFILE_FILE}`).ok;
  return paths === "" ? [] : paths.split("\n").filter((path) => !(joining && path === PROFILE_FILE));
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
 * answer is kept, where no round waits for this reviewer, or where an answer is kept already and this one, which is
 * not a report, comes after the agent delivered.
 */
export function reviewKeep(folder: string, reviewer: Reviewer, answer: string): string | null {
  const { root } = projectAt(folder);
  const work = nameOfBranch(git(root, "branch", "--show-current") ?? "");
  const round = work === null ? undefined : readRounds(root, work).at(-1);
  if (work === null || round === undefined) return null;
  if (!round.reviewers.includes(reviewer) || round.reports[reviewer] !== undefined) return null;
  const file = keptAnswer(root, work, round.round, reviewer);
  const wrong = (said: string): string | null => (existsSync(file) ? null : said);
  try {
    const { commit } = parseReport(answer);
    if (!round.head.startsWith(commit))
      return wrong(
        `Your report names commit ${commit}, and the pack names ${round.head.slice(0, 7)}. Answer again, in the form that your instructions give.`,
      );
  } catch (error) {
    return wrong(
      `${error instanceof Error ? error.message : String(error)}. Answer again, in the form that your instructions give, with nothing before its first line.`,
    );
  }
  writeFileSync(file, answer);
  return null;
}

/** `honsha review record`: records the answers that were kept as the reviewers ended, and says what comes next. */
export function reviewRecordKept(folder: string, log: Log): void {
  const { root } = projectAt(folder);
  const work = currentWork(root);
  const round = readRounds(root, work.name).at(-1);
  if (round === undefined) throw new Error("no round is open: `honsha review` builds the pack first");
  const missing = missingReports(round);
  if (missing.length === 0)
    throw new Error(`round ${round.round} is recorded already: a new report belongs to a new round`);
  const kept = missing.filter((reviewer) => existsSync(keptAnswer(root, work.name, round.round, reviewer)));
  if (kept.length === 0) {
    throw new Error(
      `no answer is kept for round ${round.round}: start ${missing.map((reviewer) => `honsha:${reviewer}`).join(" and ")} with the prompt that \`honsha review\` prints and nothing more, and run this when the agent has ended`,
    );
  }
  for (const reviewer of kept) {
    const file = keptAnswer(root, work.name, round.round, reviewer);
    reviewRecord(folder, reviewer, readFileSync(file, "utf8"), log);
    rmSync(file);
  }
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
  // Before the lane is taken at its word: a smaller one would have a lighter review, or none.
  const lowered = loweredLane(root, profile.defaultBranch, work);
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

  const head = mustGit(root, "rev-parse", "HEAD");
  const base = git(root, "merge-base", profile.defaultBranch, "HEAD");
  if (base === null) throw new Error(noBase(profile.defaultBranch));
  const files = mustGit(root, "diff", "--name-status", base, head, "--", ...REVIEWED);
  if (files === "") throw new Error(`there is nothing to review: the branch changes nothing outside ${WORK_FOLDER}/`);
  const paths = changedPaths(root, profile.defaultBranch, head) ?? [];
  const sections = ASKED_SECTIONS.map((heading): [string, string] => [
    heading,
    (parsed.sections.get(heading) ?? []).join("\n").trim(),
  ]);
  const asked = markOf(sections);

  const rounds = readRounds(root, work.name);
  const last = rounds.at(-1);
  const reasons = securityReasons(paths, profile, lane);
  const wanted = new Set<Reviewer>(["reviewer"]);
  if (reasons.length > 0 || rounds.some((round) => round.reviewers.includes("security-reviewer")))
    wanted.add("security-reviewer");
  // A round stands for this commit where it read the same change, with every reviewer that the change calls for now.
  const stands =
    last !== undefined &&
    sameChange(root, last.head, head) &&
    [...wanted].every((reviewer) => last.reviewers.includes(reviewer));
  if (last !== undefined && stands) {
    const complete = missingReports(last).length === 0;
    if (complete && roundPassed(last))
      return log(`The review passed already on this change, in round ${last.round}. Go on to finish the work.`);
    // What the person decided about a finding is written in the work's file, and the next round reads the change against it.
    if (last.asked === undefined || last.asked === asked) {
      if (!complete) return instructions(root, work.name, last, reasons, log);
      throw new Error(
        `round ${last.round} failed, and neither the change nor what the work's file asks of it is different: correct what fails it and commit, then run this again`,
      );
    }
  }

  // A round whose reports were never all recorded was not run: the new one takes its place and its number.
  const complete = rounds.filter((round) => missingReports(round).length === 0);
  const earlier = complete.at(-1) ?? null;
  const number = (earlier?.round ?? 0) + 1;
  if (failedAlone(root) >= ROUND_LIMIT) throw new Error(STOP);

  // The reviewers cannot run anything, so the pack tells them what was run for them, on the commit that they read.
  if (!verifyAfresh({ root, profile }, log).passed) {
    throw new Error(
      "the project's checks fail on this commit, and the reviewers read a change that passes them: correct it first",
    );
  }
  // A secret stops the work before anyone reads it, and so does a vulnerable dependency that the work brings in.
  const secrets = workSecrets(root, profile.defaultBranch, work.name);
  if (secrets.problem !== null) throw new Error(secrets.problem);
  log(secrets.line);
  const dependencies = workDependencies({ root, profile }, base, work.name, paths, scan);
  if (dependencies !== null && dependencies.problem !== null) throw new Error(dependencies.problem);
  if (dependencies !== null) log(dependencies.line);
  // The lines that no test runs are too many: the reviewers read a change that its tests cover as the profile asks.
  const coverage = workCoverage({ root, profile }, base);
  if (coverage !== null && coverage.problem !== null) throw new Error(`${coverage.problem}. Add the tests first`);
  if (coverage !== null) log(coverage.line);

  const round: Round = {
    round: number,
    head,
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
      ...REVIEWED,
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
      defaultBranch: profile.defaultBranch,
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
      changed: sinceApproval(root, profile.defaultBranch, work),
      principles: readFileSync(join(PLUGIN_ROOT, "core", "first-principles.md"), "utf8"),
      cards: CARDS.filter((card) => card !== "security" || wanted.has("security-reviewer")).map((card) =>
        readCard(card),
      ),
    }),
  );
  writeFileSync(
    join(target, "meta.json"),
    `${JSON.stringify({ round: number, head, reviewers: round.reviewers, asked }, null, 2)}\n`,
  );
  instructions(root, work.name, round, reasons, log);
}

const STOP =
  `${ROUND_LIMIT} rounds have failed since the person last wrote. Stop here: give them the findings that still fail, in the ` +
  "reviewers' words, and what you recommend. The next round runs after their answer";

export function reviewRecord(folder: string, reviewer: string, answer: string, log: Log): void {
  const { root, profile } = projectAt(folder);
  const work = currentWork(root);
  const round = readRounds(root, work.name).at(-1);
  if (round === undefined) throw new Error("no round is open: `honsha review` builds the pack first");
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
  writeFileSync(join(roundFolder(root, work.name, round.round), `${reviewer}.md`), reportText(answer));
  round.reports[reviewer] = reportText(answer);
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

  const missing = missingReports(round);
  if (missing.length > 0) {
    // Where another answer is kept already, the record that follows this one says where the round stands.
    if (missing.some((each) => existsSync(keptAnswer(root, work.name, round.round, each)))) return;
    return log(
      `Still to come in round ${round.round}: ${missing.join(", ")}. Start it as \`honsha review\` says, then run \`honsha review record\` again.`,
    );
  }
  log("");
  if (roundPassed(round)) {
    log(`Round ${round.round} passed. Go on to finish the work.`);
    log(
      guarded
        ? "What it left open is copied into the work's file when the work closes, of the security reviewer's the count alone. A change of the code now is read by"
        : "What it left open is copied into the work's file when the work closes. A change of the code now is read by",
    );
    log("another round: correct a low finding only where that is worth it.");
  } else if (countFailedAlone(root) >= ROUND_LIMIT) {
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

/** Where a work's review stands for the commit that would be closed. Only a passed review closes a work. */
export function reviewStanding({ root, profile }: Project, work: string, lane: string, head: string): ReviewStanding {
  const paths = changedPaths(root, profile.defaultBranch, head);
  const rounds = readRounds(root, work);
  if (lane === "quick") {
    // The lane with no review is not a way around the review of what always has one, nor out of one that began.
    const reasons = sensitiveReasons(paths ?? [], profile.sensitivePaths);
    const problems = reasons.map(
      (reason) =>
        `the quick lane has no review, and the change touches ${reason}: raise the lane with \`honsha work lane planned\`, and go on from its plan`,
    );
    if (paths === null) problems.push(noBase(profile.defaultBranch));
    if (rounds.length > 0)
      problems.push("the work's review has begun, and a lane is never made smaller: set `Lane` back to what it was");
    return { problems, section: ["None: the quick lane has no review."] };
  }
  const last = rounds.at(-1);
  const standing = (problem: string | null): ReviewStanding => ({
    problems: problem === null ? [] : [problem],
    section: reviewSection(rounds, root, profile.public),
  });
  if (last === undefined) return standing("the change has not been reviewed: run `honsha review`");
  if (!sameChange(root, last.head, head)) {
    return standing(
      `the change is not the one that round ${last.round} read (${last.head.slice(0, 7)}): run \`honsha review\` again`,
    );
  }
  if (securityReasons(paths ?? [], profile, lane).length > 0 && !last.reviewers.includes("security-reviewer")) {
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
