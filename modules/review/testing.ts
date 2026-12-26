// How the tests of any module record a reviewer's answer.

import { type Log, projectAt } from "../../base/project.ts";
import { reviewKeep, reviewRecord } from "./rounds.ts";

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
