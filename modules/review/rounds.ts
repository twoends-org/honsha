// The commands of `honsha review`: they build the pack that the reviewers read, run the checks while these read, record
// the answers and say what comes next.

import { existsSync, mkdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startLines } from "../../base/agents.ts";
import { keepFirst } from "../../base/answers.ts";
import { cardsFor } from "../../base/cards.ts";
import { changedFiles, pathsOf } from "../../base/change.ts";
import { Stopped } from "../../base/commands.ts";
import { countFindings, findingsLine, reportText, type Severity } from "../../base/findings.ts";
import { heldMeanwhile, mustPassGates, runGates } from "../../base/gates.ts";
import { commitsArgs, diffArgs, git, linksIn, mustDiffNames, mustGit } from "../../base/git.ts";
import { piped } from "../../base/input.ts";
import { isKept, keeperOf, writeRequest } from "../../base/keeper.ts";
import type { Asked, Change } from "../../base/module.ts";
import { pause } from "../../base/programs.ts";
import { type Log, type Project, projectAt } from "../../base/project.ts";
import {
  heldBecause,
  keptReaders,
  NOT_SAID_PUBLIC,
  type ReadersKept,
  readersFor,
  askReaders,
  unknownReaders,
  UNSAID,
} from "../../base/readers.ts";
import { slashes, opening } from "../../base/text.ts";
import { keepTime } from "../../base/times.ts";
import {
  failedInARow,
  filesShown,
  isComplete,
  isStop,
  missingReports,
  parseReport,
  renderPack,
  type Round,
  type RoundRecord,
  reviewersFailed,
  reviewersPassed,
  roundPassed,
  seenOfSecurity,
  thereBefore,
} from "./report.ts";
import {
  afterPass,
  askedOf,
  CORRECT,
  correctOnceAnswered,
  criteriaIn,
  markOf,
  readAsItIs,
  sameAsked,
  unverifiedLines,
} from "./standing.ts";
import {
  answeredIn,
  answerFile,
  checksRunning,
  counted,
  packFile,
  readRounds,
  reportFile,
  roundFolder,
  runChecksAlone,
  stopChecks,
  stopFile,
  titleOf,
  writeChecks,
} from "./state.ts";
import { OTHERS_FIRST, publishes } from "./settings.ts";
import { confidentialReviewers, reviewersOn, wantedFor } from "./who.ts";

export function reviewAsk(project: Project, log: Log, text = piped("what the person asked")): void {
  if (isKept(project))
    throw new Error(
      "in this project the file of the open change says what the person asked, and the reviewers read it there",
    );
  if (publishes(project)) titleOf([["Request", text]]);
  writeRequest(project, text);
  log("written  what the person asked of this change, for its reviewers. Written again, it takes this one's place.");
  if (publishes(project)) {
    log(
      "Its first line goes out with the change, as the message of the commit: whoever reads the repository reads it.",
    );
    log(OTHERS_FIRST);
    log(
      "A commit of another author goes out by a branch that the person merges, and never by `honsha publish`: such a change is reviewed there, before that branch is pushed.",
    );
  }
  log(BEFORE_ROUNDS);
}

const BEFORE_ROUNDS =
  "Before the first round, look for what most of them fail for: a behaviour that changed, a refusal and a failure too, " +
  "with no test that fails without the change; and a comment, a document or a message that the change made untrue.";

const BEFORE_NEXT =
  "Before anyone reads the next round, look again at your corrections alone: take away each one of a behaviour and see a " +
  "test fail; see that none breaks what worked before; and that every comment and document is still true, and needed.";

function waitingRound(project: Project, reviewer: string): { name: string; round: Round } | null {
  const name = keeperOf(project).open(project)?.name;
  const round = name === undefined ? undefined : readRounds(project.root, name).at(-1);
  if (name === undefined || round === undefined || !missingReports(round).includes(reviewer)) return null;
  return { name, round };
}

export function reviewPack(project: Project, reviewer: string): string | null {
  const waiting = waitingRound(project, reviewer);
  return waiting === null ? null : packFile(project.root, waiting.name, waiting.round.round);
}

function instructions({ root, profile }: Project, name: string, round: Round, reasons: string[], log: Log): void {
  const pack = packFile(root, name, round.round);
  log("");
  log(`Round ${round.round}, on commit ${round.head.slice(0, 7)}.`);
  for (const reason of reasons) log(`${reason}.`);
  log("");
  if (round.checks === null) {
    log(
      checksRunning(root, name)
        ? "Its checks are running: start none beside them."
        : "Start the checks in the background first, and do not wait for them: `honsha review checks`.",
    );
    log("They run in this folder: commit nothing and change no file until they have ended.");
    log("");
  }
  const missing = missingReports(round);
  if (missing.length === 0)
    return log("Every reviewer has answered: once the checks have ended they say what comes next.");
  const agents = missing.map((agent) => ({ agent, pack }));
  for (const line of startLines(profile, agents)) log(line);
  log("");
  const checks =
    round.checks === null
      ? " Wait for no check before that: where a reviewer fails the change it stops them, and else it says what comes next."
      : "";
  log(
    `An answer is kept as its agent ends: you carry none. When they have ended, run \`honsha review record\`.${checks}`,
  );
}

/** It may run again on the same round, where the checks failed for a cause that is not in the change. */
export function reviewChecks(folder: string, log: Log): void {
  const project = projectAt(folder);
  const { root } = project;
  const asked = askedOf(project, log);
  const { change } = asked;
  const { name } = change;
  const rounds = readRounds(root, name);
  const round = rounds.at(-1);
  if (round === undefined) throw new Error("no round is open: `honsha review` builds the pack first");
  const read = `round ${round.round} read ${round.head.slice(0, 7)}`;
  const at = mustGit(root, "rev-parse", "HEAD");
  const uncommitted = (): boolean => mustGit(root, "status", "--porcelain") !== "";
  if (uncommitted() || !readAsItIs(project, change, round, at))
    throw new Error(`${read}, and this folder holds something else: commit it and run \`honsha review\` again`);
  if (reviewersFailed(round))
    throw new Error(
      `round ${round.round} failed by what its reviewers found, whatever its checks say: ${correctOnceAnswered(rounds)}, then run \`honsha review\` again, whose round has its own`,
    );

  let problem: string | null = null;
  const stopAt = stopFile(root, name, round.round);
  const isStopped = runChecksAlone(root, name, () => {
    const said: string[] = [];
    const told = (line: string): void => {
      said.push(line);
      log(line);
    };
    const ran = untilStopped(() => runGates(project, change, "meanwhile", told, stopAt));
    if (ran === null) return true;
    for (const line of ran.packed) log(line);
    if (uncommitted() || mustGit(root, "rev-parse", "HEAD") !== at)
      throw new Error(
        `${read}, and the folder changed while the checks ran, so they say nothing of it: run them again`,
      );
    problem = ran.problem;
    writeChecks(root, name, round.round, { problem, said });
    return false;
  });
  if (isStopped)
    return log(
      `Round ${round.round} failed by what its reviewers found, so its checks were stopped: \`honsha review record\` said what comes next.`,
    );

  // Read again: a reviewer's answer may have been recorded while the checks ran.
  const ended = readRounds(root, name).at(-1) ?? round;
  const missing = missingReports(ended);
  if (missing.length === 0) whatNext(project, asked, ended, log);
  else {
    const then = isStop([...failedInARow(rounds.slice(0, -1)), ended])
      ? "It says what comes next."
      : `Then ${CORRECT}, and run \`honsha review\` again.`;
    log("");
    log(
      problem === null
        ? `The checks of round ${round.round} passed. ${stillToCome(missing)}`
        : `The checks failed, and so does round ${round.round}, whatever its reviewers answer. ${stillToCome(missing)} ${then}`,
    );
  }
  if (problem !== null) throw new Error(`round ${round.round} does not pass: ${problem}`);
}

/** Null where the checks were stopped. */
function untilStopped<T>(run: () => T): T | null {
  try {
    return run();
  } catch (error) {
    if (error instanceof Stopped) return null;
    throw error;
  }
}

const stillToCome = (missing: string[]): string =>
  `Once the ${missing.join(" and the ")} ended, run \`honsha review record\`.`;

/**
 * The answer is kept as the agent ends, so that the author of the change never carries the verdict on it. Gives what to
 * tell the agent where it is no report of the round, and null where it is kept, or where no round waits for this
 * reviewer or one is kept already.
 */
export function reviewKeep(project: Project, reviewer: string, answer: string): string | null {
  const waiting = waitingRound(project, reviewer);
  if (waiting === null) return null;
  const { name, round } = waiting;
  const file = answerFile(project.root, name, round.round, reviewer);
  return keepFirst(file, answer, round.head, "report", (each) => parseReport(each).commit);
}

/** Gives whether an answer was kept. Checks that can change nothing any more are stopped, and `wait` is for their end. */
function recordKept(project: Project, name: string, round: Round, log: Log, wait = pause): boolean {
  let recorded = false;
  for (const reviewer of missingReports(round)) {
    const file = answerFile(project.root, name, round.round, reviewer);
    if (!existsSync(file)) continue;
    const { atime, mtime } = statSync(file);
    recordAnswer(project, name, round, reviewer, readFileSync(file, "utf8"), log);
    // The report is as old as the answer, however late it is recorded.
    utimesSync(reportFile(project.root, name, round.round, reviewer), atime, mtime);
    rmSync(file);
    recorded = true;
    if (missingReports(round).length === 0) keepRound(project, name, round, log);
  }
  if (recorded && reviewersFailed(round) && !stopChecks(project.root, name, round.round, wait))
    log("warning  the checks of this round are still running: change no file until `honsha review checks` has ended");
  return recorded;
}

export function reviewRecord(folder: string, log: Log, wait = pause): void {
  const project = projectAt(folder);
  const asked = askedOf(project, log);
  const { name } = asked.change;
  const round = readRounds(project.root, name).at(-1);
  if (round === undefined) throw new Error("no round is open: `honsha review` builds the pack first");
  const missing = missingReports(round);
  if (isComplete(round))
    throw new Error(`round ${round.round} is recorded already: a new report belongs to a new round`);
  if (
    missing.length > 0 &&
    !missing.some((reviewer) => existsSync(answerFile(project.root, name, round.round, reviewer)))
  ) {
    throw new Error(
      `no answer is kept for round ${round.round}: start ${missing.map((reviewer) => `honsha:${reviewer}`).join(" and ")} with the prompt that \`honsha review\` prints and nothing more, and run this when the agent has ended`,
    );
  }
  recordKept(project, name, round, log, wait);
  // Read again: the checks may have ended while the answers were recorded.
  whatNext(project, asked, readRounds(project.root, name).at(-1) ?? round, log);
}

/**
 * Asks the host only for a round that a confidential reviewer reads, since what it leaves open may be written in a
 * committed file. Undefined where the host is not asked.
 */
function readersOfRound(
  project: Project,
  reviewers: string[],
  readers: typeof askReaders,
  log: Log,
): ReadersKept | undefined {
  const guarded = confidentialReviewers().filter((agent) => reviewers.includes(agent));
  const found = guarded.length === 0 ? undefined : readersFor(project, readers);
  if (found === undefined) return undefined;
  const then = `what the ${guarded.join(" and the ")} leaves open is committed as its count alone, and kept whole on this machine`;
  if (found === "anyone") log(`warning  ${NOT_SAID_PUBLIC}. Until then ${then}`);
  else if (found === "unsaid") log(`${UNSAID}: ${then}`);
  else if (found !== "some") log(`${unknownReaders(found.unknown)}: ${then}`);
  return keptReaders(found);
}

/**
 * True where the last round passed on this very change, or still waits for reports or checks: it says which, and what
 * comes next. Throws where the round failed and nothing is asked otherwise since, as another would read the same again.
 */
function standsFor(
  project: Project,
  { asked, head, reviewers, reasons }: { asked: Asked; head: string; reviewers: string[]; reasons: string[] },
  rounds: Round[],
  log: Log,
): boolean {
  const last = rounds.at(-1);
  if (last === undefined) return false;
  const { change, sections } = asked;
  const stands =
    readAsItIs(project, change, last, head) &&
    last.base === change.base &&
    reviewers.every((agent) => last.reviewers.includes(agent));
  if (!stands) return false;
  const complete = isComplete(last);
  if (complete && roundPassed(last) && sameAsked(project, asked, last)) {
    log(`The review passed already on this change, in round ${last.round}. ${afterPass(project)}`);
    sayUnverified(project, asked, last, log);
    return true;
  }
  // What the person decided about a finding is written in what is asked, and the next round reads the change against it.
  if (last.asked !== markOf(sections)) return false;
  if (complete)
    throw new Error(
      `round ${last.round} failed, and neither the change nor what is asked of it is different: ${correctOnceAnswered(rounds)}, then run this again${
        reviewersPassed(last)
          ? ". Where its checks failed for a cause that is not in the change, `honsha review checks` runs them again"
          : ""
      }`,
    );
  instructions(project, change.name, last, reasons, log);
  return true;
}

function writeRound(
  project: Project,
  { change, sections, changedSinceApproval }: Asked,
  record: RoundRecord,
  told: { earlier: Round | null; reasons: string[]; gates: string[]; meanwhile: string[]; files: string[] },
): void {
  const { root, profile } = project;
  const { earlier } = told;
  const { head } = record;
  const target = roundFolder(root, change.name, record.round);
  rmSync(target, { recursive: true, force: true });
  mkdirSync(target, { recursive: true });
  const patch = (file: string, from: string): string => {
    const output = `--output=${join(target, file)}`;
    return mustGit(root, ...diffArgs(root, output, from, head, "--", ...pathsOf(change)));
  };
  patch("diff.patch", change.base);
  // A branch sends out each commit's message too, and what one adds and a later one takes away. `honsha publish` sends
  // the whole change alone, as one commit.
  const isJoined = publishes(project) && git(root, "branch", "--show-current") === profile.defaultBranch;
  const byCommit = !isKept(project) && !isJoined;
  if (byCommit) {
    // Git takes no `--output` beside the form that a merge is shown in.
    const patches = mustGit(root, ...commitsArgs(root, `${change.base}..${head}`));
    writeFileSync(join(target, "commits.patch"), `${patches}\n`);
  }
  // From another base, a patch since the last round would hold what the default branch brought in, which is no part of
  // the change.
  const sameBase = earlier !== null && earlier.base === change.base;
  if (sameBase) patch("since.patch", earlier.head);
  writeFileSync(
    join(target, "pack.md"),
    renderPack({
      ...record,
      name: change.name,
      baseBranch: change.baseBranch,
      language: profile.language,
      folder: slashes(target),
      earlier:
        earlier === null
          ? null
          : { ...earlier, folder: slashes(roundFolder(root, change.name, earlier.round)), sameBase },
      publishes: publishes(project),
      commits: byCommit,
      reasons: told.reasons,
      gates: told.gates,
      meanwhile: told.meanwhile,
      account: change.account,
      files: told.files,
      symbolicLinks: linksIn(root, head),
      sections,
      changedSinceApproval,
      cards: cardsFor(profile, record.reviewers),
    }),
  );
  writeFileSync(join(target, "meta.json"), `${JSON.stringify(record, null, 2)}\n`);
}

/** It has no option, so that none makes a review lighter. */
export function review(folder: string, log: Log, readers = askReaders): void {
  const project = projectAt(folder);
  const { root } = project;
  const keeper = keeperOf(project);
  const asked = askedOf(project, log);
  const { change, sections, unreviewed } = asked;
  if (unreviewed !== null) return log(`${opening(unreviewed.why)}.`);
  if (publishes(project)) titleOf(sections);
  if (keeper.open(project)?.ended === true)
    throw new Error(`${change.name} is closed: what is asked of it now has it opened again first`);
  const uncommitted = mustGit(root, "status", "--porcelain");
  if (uncommitted !== "")
    throw new Error(`the reviewers read a commit, and there are changes that are not committed:\n${uncommitted}`);

  const head = mustGit(root, "rev-parse", "HEAD");
  const files = filesShown(mustDiffNames(root, "--name-status", change.base, head, "--", ...pathsOf(change)));
  if (files.length === 0) {
    const but = change.account.length === 0 ? "" : ` but ${change.account.join(", ")}, the author's account of it`;
    throw new Error(`there is nothing to review: no commit since ${change.baseBranch} changes anything${but}`);
  }
  const mark = markOf(sections);

  const rounds = readRounds(root, change.name);
  const last = rounds.at(-1);
  // Recorded first, since an answer left kept would not count in what is decided from the rounds.
  if (last !== undefined && recordKept(project, change.name, last, log)) {
    const now = readRounds(root, change.name);
    const failed = now.slice(-1).every(isComplete) ? failedInARow(now) : [];
    if (isStop(failed)) return sayStop(project, change, failed, log);
    if (failed.length > 0) log(BEFORE_NEXT);
  }
  const wanted = wantedFor(project, asked, changedFiles(root, change, head));
  for (const { agent, what } of reviewersOn(project)) {
    // Once a reviewer has read a round, it reads those that follow: it sees what became of what it found.
    if (wanted.every((each) => each.agent !== agent) && rounds.some((round) => round.reviewers.includes(agent)))
      wanted.push({ agent, what, reasons: ["an earlier round of this change, which it read"] });
  }
  const reasons = wanted
    .filter((each) => each.reasons.length > 0)
    .map((each) => `Read for ${each.what} too, because of ${each.reasons.join("; ")}`);
  const reviewers = wanted.map(({ agent }) => agent);
  if (standsFor(project, { asked, head, reviewers, reasons }, rounds, log)) return;

  // A round that holds no report was never read: the new one takes its place and its number. What changed is read from
  // the last round that every reviewer answered.
  const earlier = rounds.findLast((round) => missingReports(round).length === 0) ?? null;
  const answered = rounds.filter((round) => missingReports(round).length < round.reviewers.length);
  const number = (answered.at(-1)?.round ?? 0) + 1;

  // The reviewers can run nothing, so the pack tells them what the gates ran on the commit, and what runs while they
  // read.
  const stopped = "the change cannot be reviewed yet";
  const meanwhile = heldMeanwhile(project);
  const { packed } = mustPassGates(project, change, "before", stopped, log);

  const found = readersOfRound(project, reviewers, readers, log);
  const record = {
    round: number,
    head,
    base: change.base,
    reviewers,
    asked: mark,
    ...(found === undefined ? {} : { readers: found }),
  };
  writeRound(project, asked, record, { earlier, reasons, gates: packed, meanwhile, files });
  // Where no module checks a change, nothing is to be waited for.
  const checks = meanwhile.length === 0 ? { problem: null, said: [] } : null;
  if (checks !== null) writeChecks(root, change.name, number, checks);
  instructions(project, change.name, { ...record, reports: {}, checks }, reasons, log);
}

function sizeIn({ root }: Project, change: Change, { round, base, head }: Round): string {
  // Git may have dropped the commit of a round, where the branch was made anew since.
  const size = git(root, ...diffArgs(root, "--shortstat", base, head, "--", ...pathsOf(change)));
  return `${size?.trim() ?? "a size not known"} in round ${round}`;
}

function sayStop(project: Project, change: Change, failed: Round[], log: Log): void {
  const sizes = [...failed.slice(0, 1), ...failed.slice(-1)].map((round) => sizeIn(project, change, round));
  for (const line of [
    `${failed.length} rounds in a row have failed. Stop here, and ask the person how the change goes on, unless they said already what comes at such a stop. Until they answer correct nothing more and send nothing out: what is committed stays as it is.`,
    `The change against its base: ${sizes.join("; ")}.`,
    "Tell them how many rounds failed, what still fails, and how much the change grew beside what they approved. Then put three ways to them, with the one that you recommend:",
    "- a smaller change: say what goes out of it;",
    "- going on as it is;",
    "- giving it up.",
    "To recommend one, compare the findings of these rounds: where they come back in the same place, or do not grow fewer, the approach is what is wrong, and one more patch does not put it right.",
    "Where they answer that it goes on, smaller or as it is, have what is asked of it say what they decided, correct what fails, commit and run `honsha review`: the next stop is three more failed rounds away.",
  ])
    log(line);
}

function sayUnverified(project: Project, asked: Asked, round: Round, log: Log): void {
  const told = unverifiedLines(criteriaIn(project, asked.criteria, round));
  if (told.length === 0) return;
  log("");
  for (const line of told) log(line);
}

function recordAnswer(
  { root, profile }: Project,
  name: string,
  round: Round,
  reviewer: string,
  answer: string,
  log: Log,
): void {
  const report = parseReport(answer);
  if (!round.head.startsWith(report.commit)) {
    throw new Error(
      `the report is of commit ${report.commit}, and round ${round.round} is of ${round.head.slice(0, 7)}: it is not this round's`,
    );
  }
  const text = reportText(answer);
  writeFileSync(reportFile(root, name, round.round, reviewer), text);
  round.reports[reviewer] = text;
  log(`recorded ${reviewer}: ${report.verdict}${findingsLine(report.findings)}`);
  if (report.overruled === "finding")
    log(
      "Its verdict was `pass`, and it holds a finding of medium severity or more: the finding counts, so the round fails.",
    );
  if (report.overruled === "criterion")
    log("Its verdict was `pass`, and it answers a criterion with `not met`: the criterion counts, so the round fails.");
  if (report.hasGravePreExisting)
    log("It names a critical or high hole that was there before this change: tell the person now.");
  const before = thereBefore(answer);
  if (before > 0) {
    log(
      `Under "There before" it names what this change did not bring in (${counted(before)}): correct none of it here, and write none of it in a committed file.`,
    );
  }
  const seen = seenOfSecurity(answer);
  if (seen > 0) {
    log(
      `Under "Security" it names what somebody could use (${counted(seen)}). What this change brought in is corrected here, as any finding. What stays is told to the person in the session alone: write of it in no file, lesson or commit's message.`,
    );
  }
  const because = heldBecause(profile.public, round.readers);
  if (because !== null && confidentialReviewers().includes(reviewer)) {
    // What a change corrects is published with its correction; what it leaves open would be published alone.
    log(
      `${opening(because)}. So what the ${reviewer} found, and this change does not correct, is told to the person in the session alone:`,
    );
    log(
      "write it in no file, lesson or commit's message. A file that has to speak of it, or of what the person decided on it, names its round and its number.",
    );
  }
}

function keepRound({ root }: Project, change: string, round: Round, log: Log): void {
  const found = Object.values(round.reports).map((report) => countFindings(report).findings);
  const all = (severity: Severity): number => found.reduce((sum, each) => sum + each[severity], 0);
  const findings = { critical: all("critical"), high: all("high"), medium: all("medium"), low: all("low") };
  const took = answeredIn(root, change, round);
  keepTime(
    root,
    { what: "review", change, round: round.round, ...took, passed: reviewersPassed(round), findings },
    log,
  );
}

function whatNext(project: Project, asked: Asked, round: Round, log: Log): void {
  const missing = missingReports(round);
  if (missing.length > 0) {
    return log(
      `Round ${round.round} waits for ${missing.join(" and ")}. Where the agent is not running, start it with the line that \`honsha review\` prints; once it has ended, run \`honsha review record\` again.`,
    );
  }
  if (!isComplete(round)) {
    return log(
      `Round ${round.round} waits for its checks. Where \`honsha review checks\` is not running, run it: as it ends it says what comes next.`,
    );
  }
  log("");
  if (roundPassed(round)) {
    log(`Round ${round.round} passed. ${afterPass(project)}`);
    log(
      "Tell the person what the review left open, and correct that only where they ask: whatever is changed now is read in another round.",
    );
    sayUnverified(project, asked, round, log);
    return;
  }
  const { checks } = round;
  const running = checks === null && checksRunning(project.root, asked.change.name);
  if (checks === null && !running)
    log("Its checks did not end, and nobody waits for them: the next round runs its own.");
  else if (checks !== null && checks.problem !== null) {
    log("The checks failed on the commit that the round read:");
    for (const line of checks.said) log(`  ${line}`);
    log(`  ${checks.problem}`);
  }
  const failed = failedInARow(readRounds(project.root, asked.change.name));
  if (isStop(failed)) return sayStop(project, asked.change, failed, log);
  const first = running ? `Once \`honsha review checks\` has ended, and no sooner, ${CORRECT}` : opening(CORRECT);
  log(`Round ${round.round} failed. ${first}, then run \`honsha review\` again.`);
  log(BEFORE_NEXT);
  log(
    "Where you hold a finding to be wrong, answer it in the change: a test that proves the behaviour, or a comment where",
  );
  log("a reader would stumble as the reviewer did. The next round judges that.");
}
