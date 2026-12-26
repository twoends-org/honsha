// `honsha review` and `honsha review record`: the steps of a review that need no judgement. The first builds the pack
// that the reviewers read and says which to start; the second records the reviewers' answers and says what comes next,
// and the first records them too, where they are left kept. The checks take as long as the reviewers do, so they run
// while these read, by `honsha review checks`, and the round passes only where both pass. A round's state is kept in
// git's folder, never committed.

import { existsSync, mkdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startLines } from "../../base/agents.ts";
import { keepFirst } from "../../base/answers.ts";
import { cardsFor } from "../../base/cards.ts";
import { changedFiles, pathsOf } from "../../base/change.ts";
import { countFindings, findingsLine, reportText, type Severity } from "../../base/findings.ts";
import { heldMeanwhile, passGates, runGates } from "../../base/gates.ts";
import { commitsArgs, diffArgs, git, mustDiffNames, mustGit } from "../../base/git.ts";
import { piped } from "../../base/input.ts";
import { isKept, keeperOf, writeRequest } from "../../base/keeper.ts";
import type { Asked } from "../../base/module.ts";
import { type Log, type Project, projectAt } from "../../base/project.ts";
import { modulesOn } from "../../base/registry.ts";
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
  filesShown,
  isComplete,
  missingReports,
  parseReport,
  renderPack,
  RETHINK_AFTER,
  type Round,
  type RoundRecord,
  reviewersPassed,
  roundPassed,
  thereBefore,
} from "./report.ts";
import { CORRECT, criteriaIn, markOf, readAsItIs, sameAsked, unverifiedLines } from "./standing.ts";
import {
  answeredIn,
  answerFile,
  checksRunning,
  counted,
  packFile,
  readRounds,
  reportFile,
  roundFolder,
  runAlone,
  titleOf,
  writeChecks,
} from "./state.ts";
import { confidential, reviewersOn, wantedFor } from "./who.ts";

/** `honsha review ask`: what the person asked, where the project's changes have no file that says it. */
export function reviewAsk(project: Project, log: Log, text = piped("what the person asked")): void {
  if (isKept(project))
    throw new Error(
      "in this project the file of the open change says what the person asked, and the reviewers read it there",
    );
  if (publishes(project)) titleOf([["Request", text]]);
  writeRequest(project, text);
  log("written  what the person asked of this change, for its reviewers. Written again, it takes this one's place.");
  if (publishes(project))
    log(
      "Its first line goes out with the change, as the message of the commit: whoever reads the repository reads it.",
    );
  log(BEFORE_ROUNDS);
}

/** What most of the first rounds fail for, said while it costs no round to correct. */
const BEFORE_ROUNDS =
  "Before the first round, look for what most of them fail for: a behaviour that changed, a refusal and a failure too, " +
  "with no test that fails without the change; and a comment, a document or a message that the change made untrue.";

/** Whether `honsha publish` sends the project's changes out: no module that is on leaves that to the person. */
const publishes = ({ profile }: Project): boolean =>
  modulesOn(profile).every(({ unpublished }) => unpublished === undefined);

/** The open change and its last round, where that round waits for this reviewer's report. */
function waitingRound(project: Project, reviewer: string): { name: string; round: Round } | null {
  const name = keeperOf(project).open(project)?.name;
  const round = name === undefined ? undefined : readRounds(project.root, name).at(-1);
  if (name === undefined || round === undefined || !missingReports(round).includes(reviewer)) return null;
  return { name, round };
}

/** The pack that waits for a reviewer in a project, the one that its agent starts with there, or null. */
export function reviewPack(project: Project, reviewer: string): string | null {
  const waiting = waitingRound(project, reviewer);
  return waiting === null ? null : packFile(project.root, waiting.name, waiting.round.round);
}

function instructions(root: string, name: string, round: Round, reasons: string[], log: Log): void {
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
  for (const line of startLines(missing.map((agent) => ({ agent, pack })))) log(line);
  log("");
  const ended = round.checks === null ? "When they and the checks have ended" : "When they have ended";
  log(`An answer is kept as its agent ends: you carry none. ${ended}, run \`honsha review record\`.`);
}

/**
 * `honsha review checks`: runs the gates that take long on the commit that the open round reads, and writes down how
 * they ended. It may run again on the same round, where they failed for a cause that is not in the change.
 */
export function reviewChecks(folder: string, log: Log): void {
  const project = projectAt(folder);
  const { root } = project;
  const asked = keeperOf(project).asked(project, log);
  const { change } = asked;
  const { name } = change;
  const round = readRounds(root, name).at(-1);
  if (round === undefined) throw new Error("no round is open: `honsha review` builds the pack first");
  const read = `round ${round.round} read ${round.head.slice(0, 7)}`;
  const at = mustGit(root, "rev-parse", "HEAD");
  const uncommitted = (): boolean => mustGit(root, "status", "--porcelain") !== "";
  if (uncommitted() || !readAsItIs(project, change, round, at))
    throw new Error(`${read}, and this folder holds something else: commit it and run \`honsha review\` again`);

  let problem: string | null = null;
  runAlone(root, name, () => {
    const said: string[] = [];
    const ran = runGates(project, change, "meanwhile", (line) => {
      said.push(line);
      log(line);
    });
    for (const line of ran.packed) log(line);
    // What they passed on, or failed on, is that commit only where nothing moved.
    if (uncommitted() || mustGit(root, "rev-parse", "HEAD") !== at)
      throw new Error(
        `${read}, and the folder changed while the checks ran, so they say nothing of it: run them again`,
      );
    problem = ran.problem;
    writeChecks(root, name, round.round, { problem, said });
  });

  // Read again: a reviewer's answer may have been recorded while the checks ran.
  const ended = readRounds(root, name).at(-1) ?? round;
  const missing = missingReports(ended);
  if (missing.length === 0) whatNext(project, asked, ended, log);
  else {
    log("");
    log(
      problem === null
        ? `The checks of round ${round.round} passed. ${stillToCome(missing)}`
        : `The checks failed, and so does round ${round.round}, whatever its reviewers answer. ${stillToCome(missing)} Then ${CORRECT}, and run \`honsha review\` again.`,
    );
  }
  if (problem !== null) throw new Error(`round ${round.round} does not pass: ${problem}`);
}

const stillToCome = (missing: string[]): string =>
  `Once the ${missing.join(" and the ")} ended, run \`honsha review record\`.`;

/**
 * Keeps what a reviewer's agent answered, as the agent gives it, so that the author of the change never carries the
 * verdict on it. It gives what to tell the agent where the answer is not a report of the round, and null where the
 * answer is kept, where no round waits for this reviewer, or where an answer of this reviewer is kept already for the
 * round.
 */
export function reviewKeep(project: Project, reviewer: string, answer: string): string | null {
  const waiting = waitingRound(project, reviewer);
  if (waiting === null) return null;
  const { name, round } = waiting;
  const file = answerFile(project.root, name, round.round, reviewer);
  return keepFirst(file, answer, round.head, "report", (each) => parseReport(each).commit);
}

/**
 * Records each answer that is kept for a round, as its agent gave it, and takes its file away once it is recorded. It
 * gives whether there was one.
 */
function recordKept(project: Project, name: string, round: Round, log: Log): boolean {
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
  return recorded;
}

/** `honsha review record`: records the answers that were kept as the reviewers ended, and says what comes next. */
export function reviewRecord(folder: string, log: Log): void {
  const project = projectAt(folder);
  const asked = keeperOf(project).asked(project, log);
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
  recordKept(project, name, round, log);
  whatNext(project, asked, round, log);
}

/**
 * Asks the host who reads the repository for a round that a confidential reviewer reads, where the profile does not say
 * that anyone can: what that reviewer leaves open may be written in a file that is committed. It says what the answer
 * changes, and gives it as the round's record keeps it; nothing where the host is not asked.
 */
function readersOfRound(
  project: Project,
  reviewers: string[],
  readers: typeof askReaders,
  log: Log,
): ReadersKept | undefined {
  const guarded = confidential().filter((agent) => reviewers.includes(agent));
  const found = guarded.length === 0 ? undefined : readersFor(project, readers);
  if (found === undefined) return undefined;
  const then = `what the ${guarded.join(" and the ")} leaves open is committed as its count alone, and kept whole on this machine`;
  if (found === "anyone") log(`warning  ${NOT_SAID_PUBLIC}. Until then ${then}`);
  else if (found === "unsaid") log(`${UNSAID}: ${then}`);
  else if (found !== "some") log(`${unknownReaders(found.unknown)}: ${then}`);
  return keptReaders(found);
}

/**
 * Whether the last round answers for this commit, so that no other is made: it passed on this very change, or some of
 * its reports or its checks are still to come. It says so, and what comes next. One that failed on it, with nothing asked
 * otherwise since, is an error: another round would read the same again.
 */
function standsFor(
  project: Project,
  { asked, head, reviewers, reasons }: { asked: Asked; head: string; reviewers: string[]; reasons: string[] },
  last: Round,
  log: Log,
): boolean {
  const { change, sections } = asked;
  // A round stands for this commit where it read the same change from the same base, with every reviewer that the
  // change calls for now.
  const stands =
    readAsItIs(project, change, last, head) &&
    last.base === change.base &&
    reviewers.every((agent) => last.reviewers.includes(agent));
  if (!stands) return false;
  const complete = isComplete(last);
  if (complete && roundPassed(last) && sameAsked(project, asked, last)) {
    log(`The review passed already on this change, in round ${last.round}. ${keeperOf(project).passed}`);
    sayUnverified(project, asked, last, log);
    return true;
  }
  // What the person decided about a finding is written in what is asked, and the next round reads the change against it.
  if (last.asked !== markOf(sections)) return false;
  if (complete)
    throw new Error(
      `round ${last.round} failed, and neither the change nor what is asked of it is different: ${CORRECT}, then run this again${
        last.checks?.problem === null
          ? ""
          : ". Where its checks failed for a cause that is not in the change, `honsha review checks` runs them again"
      }`,
    );
  instructions(project.root, change.name, last, reasons, log);
  return true;
}

/** Writes a round's folder: the patches that its reviewers read, the pack that they start from, and its record. */
function writeRound(
  project: Project,
  { change, sections, since }: Asked,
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
  // Where the change goes out by its branch, so does what a commit says, and what one adds and a later one takes away.
  // From the default branch it goes out by `honsha publish`, as one commit that holds the whole change alone.
  const isJoined = publishes(project) && git(root, "branch", "--show-current") === profile.defaultBranch;
  const byCommit = !isKept(project) && !isJoined;
  if (byCommit) {
    // Git takes no `--output` beside the form that a merge is shown in.
    const patches = mustGit(root, ...commitsArgs(root, `${change.base}..${head}`));
    writeFileSync(join(target, "commits.patch"), `${patches}\n`);
  }
  // From another base, what lies between the last round's commit and this one holds what the default branch brought
  // in, which is no part of the change: the reviewers are told to read the whole of it again.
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
      sections,
      since,
      cards: cardsFor(profile, record.reviewers),
    }),
  );
  writeFileSync(join(target, "meta.json"), `${JSON.stringify(record, null, 2)}\n`);
}

/**
 * It takes no option: there is one way to have a change reviewed, and none to make a review lighter. `readers` asks
 * the host who can read the repository, another in a test alone.
 */
export function review(folder: string, log: Log, readers = askReaders): void {
  const project = projectAt(folder);
  const { root } = project;
  const keeper = keeperOf(project);
  const asked = keeper.asked(project, log);
  const { change, sections, unreviewed } = asked;
  if (unreviewed !== null) return log(`${opening(unreviewed.why)}.`);
  if (publishes(project)) titleOf(sections);
  if (keeper.open(project)?.ended === true)
    throw new Error(`${change.name} is closed: what is asked of it now has it opened again first`);
  const uncommitted = mustGit(root, "status", "--porcelain");
  if (uncommitted !== "")
    throw new Error(`the reviewers read a commit, and there are changes that are not committed:\n${uncommitted}`);

  const head = mustGit(root, "rev-parse", "HEAD");
  // The names as git holds them, each shown then as the plugin quotes a name: git's own quoting is not the plugin's.
  const files = filesShown(mustDiffNames(root, "--name-status", change.base, head, "--", ...pathsOf(change)));
  if (files.length === 0) {
    const but = change.account.length === 0 ? "" : ` but ${change.account.join(", ")}, the author's account of it`;
    throw new Error(`there is nothing to review: no commit since ${change.baseBranch} changes anything${but}`);
  }
  const mark = markOf(sections);

  const rounds = readRounds(root, change.name);
  const last = rounds.at(-1);
  // What the reviewers answered is recorded before anything is decided from the rounds: whether one stands, the number
  // of the next, the count of rounds that fail. An answer left kept would count in none of them.
  if (last !== undefined && recordKept(project, change.name, last, log)) sayRethink(project, change.name, log);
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
  if (last !== undefined && standsFor(project, { asked, head, reviewers, reasons }, last, log)) return;

  // A round that holds a report is kept, and the new one takes the next number; one that holds none was not run, and
  // the new one takes its place and its number. What changed is read from the last round that is complete.
  const earlier = rounds.findLast((round) => missingReports(round).length === 0) ?? null;
  const answered = rounds.filter((round) => missingReports(round).length < round.reviewers.length);
  const number = (answered.at(-1)?.round ?? 0) + 1;

  // Nobody reads a change that fails one of these gates. The reviewers cannot run anything, so the pack tells them what
  // the gates ran for them, on the commit that they read, and what runs there while they read.
  const stopped = "the change cannot be reviewed yet";
  const meanwhile = heldMeanwhile(project);
  const { packed } = passGates(project, change, "before", stopped, log);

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
  instructions(root, change.name, { ...record, reports: {}, checks }, reasons, log);
}

/** Said once rounds go on failing: there is no limit to them, and a patch over a patch is no way out of them. */
const RETHINK =
  "Before you correct anything more, compare the findings of these rounds: where they come back in the same place, or do not " +
  "grow fewer, the approach is what is wrong. Make it simpler, or take another, in place of one more patch; where that " +
  "changes what the person approved, put it to them first. At the end tell them what made the change take so many rounds.";

/** Says it where the last round is complete, and the rounds that failed in a row up to it are as many as call for it. */
function sayRethink({ root }: Project, name: string, log: Log): void {
  const rounds = readRounds(root, name);
  const complete = rounds.filter(isComplete);
  if (complete.length === 0 || complete.at(-1) !== rounds.at(-1)) return;
  const failed = complete.length - (complete.findLastIndex(roundPassed) + 1);
  if (failed >= RETHINK_AFTER) log(`${failed} rounds in a row have failed. ${RETHINK}`);
}

/** Says of a round that passed which criteria it did not verify. */
function sayUnverified(project: Project, asked: Asked, round: Round, log: Log): void {
  const told = unverifiedLines(criteriaIn(project, asked.criteria, round));
  if (told.length === 0) return;
  log("");
  for (const line of told) log(line);
}

/** Records a reviewer's answer in its round, and says what it holds. */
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
      "It says `pass` and names a finding of medium severity or more in the change: the finding counts, and it fails.",
    );
  if (report.overruled === "criterion")
    log("It says `pass` and answers a criterion with `not met`: the criterion counts, and it fails.");
  if (report.graveBefore)
    log("It names a critical or high hole that was there before this change: tell the person now.");
  const before = thereBefore(answer);
  if (before > 0) {
    log(
      `What it names under "There before" (${counted(before)}) is no finding of this change: correct none of it here, and write none of it in a committed file.`,
    );
  }
  const because = heldBecause(profile.public, round.readers);
  if (because !== null && confidential().includes(reviewer)) {
    // What a change corrects is published with its correction; what it leaves open would be published alone.
    log(
      `${opening(because)}. What the ${reviewer} found, and this change does not correct, is written in no committed file,`,
    );
    log(
      "a lesson included, and in no commit's message: tell it to the person in the session alone. Where a committed file must speak of it, of what",
    );
    log(
      "the person decided about it too, name it by its round and its number. A finding that the change corrects is told by its correction, its test and its lesson, as any other.",
    );
  }
}

/** Keeps how long the reviewers of a round took and what they found, by severity, as the last answer is recorded. */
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

/** Says what comes next in a round whose kept answers are recorded: what is still to come, or how the round ended. */
function whatNext(project: Project, asked: Asked, round: Round, log: Log): void {
  const missing = missingReports(round);
  if (missing.length > 0) {
    return log(
      `Still to come in round ${round.round}: ${missing.join(", ")}. Start it as \`honsha review\` says, then run \`honsha review record\` again.`,
    );
  }
  if (round.checks === null) {
    return log(
      `Still to come in round ${round.round}: its checks. Where \`honsha review checks\` is running, wait for its end; else run it. It says what comes next.`,
    );
  }
  log("");
  if (roundPassed(round)) {
    log(`Round ${round.round} passed. ${keeperOf(project).passed}`);
    log(
      "The review has ended, and what is changed from here on is read in another round. Tell the person what it left open, and correct that only where they ask.",
    );
    sayUnverified(project, asked, round, log);
    return;
  }
  if (round.checks.problem !== null) {
    log("The checks failed on the commit that the round read:");
    for (const line of round.checks.said) log(`  ${line}`);
    log(`  ${round.checks.problem}`);
  }
  log(`Round ${round.round} failed. ${opening(CORRECT)}, then run \`honsha review\` again.`);
  sayRethink(project, asked.change.name, log);
  log("A finding that you hold to be wrong you do not set aside: show it in the change, with a test that proves the");
  log("behaviour or a comment where a reader would stumble as the reviewer did, and the next round judges that.");
}
