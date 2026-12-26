// How the tests of any module have a change reviewed, and record a reviewer's answer.

import { keeperOf } from "../../base/keeper.ts";
import { type Log, projectAt } from "../../base/project.ts";
import { review, reviewChecks, reviewKeep, reviewRecord } from "./rounds.ts";
import { readRounds } from "./state.ts";

/** Has a change reviewed as a session does: the round is built, and its checks run where they are still to. */
export function reviewAndCheck(repository: string, log: Log, readers?: Parameters<typeof review>[2]): void {
  review(repository, log, readers);
  const project = projectAt(repository);
  const change = keeperOf(project).open(project);
  const round = change === null ? undefined : readRounds(repository, change.name).at(-1);
  if (round !== undefined && round.checks === null) reviewChecks(repository, log);
}

/**
 * Records a reviewer's report as the command does: the answer is kept as the end of the reviewer's agent keeps it,
 * and `honsha review record` then records what is kept. It throws what the agent would be told where the answer is
 * no report of the round.
 */
export function recordReport(repository: string, reviewer: string, answer: string, log: Log): void {
  const told = reviewKeep(projectAt(repository), reviewer, answer);
  if (told !== null) throw new Error(told);
  reviewRecord(repository, log);
}
