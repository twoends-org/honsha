// Where the review of a change stands, for whoever is to end it: only one that passed on this very change ends it.

import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { changedFiles, sameChange } from "../../base/change.ts";
import { mustGit } from "../../base/git.ts";
import { isKept, keeperOf } from "../../base/keeper.ts";
import type { Asked, Change, Verdict } from "../../base/module.ts";
import { type Log, machineFolders, type Project, sharedStateFolder } from "../../base/project.ts";
import { heldBecause } from "../../base/readers.ts";
import {
  type CriteriaStanding,
  failedInARow,
  isComplete,
  isStop,
  keptReview,
  missingReports,
  reviewRecord,
  type Round,
  roundPassed,
  seenOfSecurity,
  leavesOpen,
  thereBefore,
  verifiedCriteria,
} from "./report.ts";
import { slashes } from "../../base/text.ts";
import { counted, readRounds, reportFile } from "./state.ts";
import { confidentialReviewers, reviewersOn, wantedFor } from "./who.ts";

/**
 * The rounds go with the worktree that the change was made in, so the last reports are kept in the folder of git that
 * every worktree shares. A change that ends again writes them again, and none is deleted.
 */
function keepReports(root: string, name: string, last: Round | undefined): void {
  const shared = sharedStateFolder(root);
  for (const [reviewer, report] of Object.entries(last?.reports ?? {})) {
    const file = join(shared, keptReview(name, reviewer));
    try {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, report);
    } catch (error) {
      throw new Error(
        `the ${reviewer}'s report could not be kept at ${slashes(file)}: ${error instanceof Error ? error.message : String(error)}. ` +
          "Nothing of the change's end was written, though a report kept before this one stays: run this again once the way is clear",
        { cause: error },
      );
    }
  }
}

const NO_REQUEST =
  "the reviewers read a change against what the person asked, and nothing says it of this one: write it down " +
  "with `honsha review ask`, which takes it on stdin, whole, under a line that names the change, with what must hold at the end as a numbered list. What " +
  "was written before the branch moved, with no commit of its own yet, or was rebased is written again";

export function askedOf(project: Project, log: Log): Asked {
  const asked = keeperOf(project).asked(project, log);
  if (asked === null) throw new Error(NO_REQUEST);
  return asked;
}

export const afterPass = (project: Project): string =>
  keeperOf(project).oncePassed ??
  "Have the change go out as the project says: by `honsha publish`, or where that refuses by a branch, which the person merges. A branch sends each commit out as it is, so it is reviewed on the branch.";

/**
 * Whether the last round passed on what this commit holds: what is added to the change after that, such as a lesson, no
 * reviewer has read.
 */
export function wasRead(project: Project): boolean {
  const change = keeperOf(project).open(project);
  const last = change === null ? undefined : readRounds(project.root, change.name).at(-1);
  if (change === null || last === undefined || !isComplete(last) || !roundPassed(last)) return false;
  return sameChange(project.root, change, last.head, "HEAD");
}

export const markOf = (sections: Asked["sections"]): string =>
  createHash("sha256").update(JSON.stringify(sections)).digest("hex").slice(0, 16);

/**
 * A module that keeps the changes shows the person, before they merge, what changed in what is asked since they approved
 * it: so there a round that passed stands. Elsewhere the session writes the request, and one written again after the round
 * was read by no one.
 */
export const sameAsked = (project: Project, { sections }: Asked, round: Round): boolean =>
  isKept(project) || round.asked === markOf(sections);

export function criteriaIn(project: Project, criteria: string[], round: Round): CriteriaStanding {
  const reader = reviewersOn(project).find(({ always }) => always)?.agent ?? "";
  return verifiedCriteria(round.reports[reader] ?? "", criteria, machineFolders(project.root));
}

/**
 * A round passes with criteria that it did not verify, and nothing else of the review tells them apart from those that
 * are met.
 */
export function unverifiedLines({ total, unverified }: CriteriaStanding): string[] {
  if (unverified.length === 0) return [];
  const of = total === 1 ? "the one acceptance criterion" : `${unverified.length} of the ${total} acceptance criteria`;
  return [
    `The last round did not verify ${of}, so nothing here says that ${unverified.length === 1 ? "it is" : "they are"} met:`,
    ...unverified.flatMap(({ number, criterion, reason, answered }) => [
      `  ${number}. ${criterion}`,
      `     ${answered ? "the reviewer: " : ""}${reason}`,
    ]),
    "Tell the person each one, with the reason and the proof that you have of it, or that it is missing: they decide.",
  ];
}

/** What the last reports hold that no record of the change says. */
function unwrittenLines(root: string, name: string, last: Round): string[] {
  return Object.entries(last.reports).flatMap(([reviewer, report]) => {
    const [before, seen] = [thereBefore(report), seenOfSecurity(report)];
    const file = reportFile(root, name, last.round, reviewer);
    return [
      ...(before === 0
        ? []
        : [
            `The ${reviewer}'s last report holds ${counted(before)} under "There before": what was there before this change, and no finding of it.`,
            `Tell the person how many, in the session alone, and that the report holds them: ${file}, which is kept.`,
          ]),
      ...(seen === 0
        ? []
        : [
            `The ${reviewer}'s last report holds ${counted(seen)} under "Security", and no commit says what.`,
            `Tell the person each, in the session alone, and that the report holds them: ${file}, which is kept.`,
          ]),
    ];
  });
}

/**
 * Where the person merges, two commits that hold the same are one change. Elsewhere the round has to have read this
 * very commit: a branch that is pushed sends out each one, and a file that one added and the next took away, or a
 * message, would go out unread.
 */
export const readAsItIs = (project: Project, change: Change, { head }: Round, at: string): boolean =>
  isKept(project)
    ? sameChange(project.root, change, head, at)
    : head === mustGit(project.root, "rev-parse", "--verify", at);

export const CORRECT =
  "correct in one go everything that fails it, each behaviour with a test that fails without its correction, commit";

/** For a command that is run after the one that said to stop, which cannot tell whether the person answered since. */
export function correctOnceAnswered(rounds: Round[]): string {
  const failed = failedInARow(rounds);
  return isStop(failed)
    ? `with it ${failed.length} rounds in a row have failed, so the person says first how the change goes on. Where they said to go on, ${CORRECT}`
    : CORRECT;
}

function problemOf(project: Project, asked: Asked, rounds: Round[], wanted: string[]): string | null {
  const last = rounds.at(-1);
  const again = "run `honsha review` again";
  const { change } = asked;
  if (last === undefined) return "the change has not been reviewed: run `honsha review`";
  if (!readAsItIs(project, change, last, "HEAD"))
    return `the change is not the one that round ${last.round} read (${last.head.slice(0, 7)}): ${again}`;
  if (last.base !== change.base)
    return `round ${last.round} read the change from ${last.base.slice(0, 7)}, and it is read from ${change.base.slice(0, 7)} now: ${again}`;
  if (!sameAsked(project, asked, last))
    return `what is asked of the change is not what round ${last.round} read it against: ${again}`;
  const unread = wanted.filter((agent) => !last.reviewers.includes(agent));
  if (unread.length > 0)
    return `round ${last.round} was not read by the ${unread.join(" and the ")}, which the change calls for now: ${again}`;
  const missing = missingReports(last);
  if (missing.length > 0)
    return `round ${last.round} of the review still lacks the report of the ${missing.join(" and the ")}`;
  if (!isComplete(last)) return `the checks of round ${last.round} did not end: run \`honsha review checks\``;
  if (!roundPassed(last))
    return `round ${last.round} of the review failed: ${correctOnceAnswered(rounds)}, then ${again}`;
  return null;
}

export function verdictOn(project: Project, asked: Asked): Verdict {
  const { root, profile } = project;
  const { change, unreviewed } = asked;
  // Throws where there is no commit yet: a round reads one.
  mustGit(root, "rev-parse", "--verify", "HEAD");
  const rounds = readRounds(root, change.name);
  const wanted = wantedFor(project, asked, changedFiles(root, change));
  if (unreviewed !== null) {
    const { why, otherwise } = unreviewed;
    // A change that no one reviews is not a way around the review of what always has one, nor out of one that began.
    const problems = wanted
      .flatMap(({ reasons }) => reasons)
      .map((reason) => `${why}, and the change touches ${reason}: ${otherwise}`);
    if (rounds.length > 0) problems.push(`the change's review has begun, and ${why}: ${otherwise}`);
    return { problems, record: [`None: ${why}.`], unproved: [], tell: [], confidential: false, keep: () => {} };
  }
  const last = rounds.at(-1);
  const problem = problemOf(
    project,
    asked,
    rounds,
    wanted.map(({ agent }) => agent),
  );
  const because = heldBecause(profile.public, last?.readers);
  const held = because === null ? null : { because, agents: confidentialReviewers() };
  const criteria = last === undefined ? { total: 0, unverified: [] } : criteriaIn(project, asked.criteria, last);
  return {
    problems: problem === null ? [] : [problem],
    record: reviewRecord(change.name, rounds, machineFolders(root), held, criteria.unverified.length),
    unproved: criteria.unverified.map(
      ({ number, reason }) => `criterion ${number}, not verified by the review: ${reason}`,
    ),
    tell: [...(last === undefined ? [] : unwrittenLines(root, change.name, last)), ...unverifiedLines(criteria)],
    confidential: held === null && confidentialReviewers().some((agent) => leavesOpen(last?.reports[agent] ?? "")),
    keep: () => keepReports(root, change.name, last),
  };
}
