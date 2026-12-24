// The rounds of a review as they are kept, in the plugin's folder inside git's own and never committed.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { readRecord } from "../../base/json.ts";
import { stateFolder } from "../../base/project.ts";
import { isRoundRecord, type Round } from "./report.ts";

export const slashes = (path: string): string => path.replaceAll("\\", "/");

export const counted = (lines: number): string => `${lines} ${lines === 1 ? "line" : "lines"}`;

const reviewFolder = (root: string, name: string): string => join(stateFolder(root), "review", name);

export const roundFolder = (root: string, name: string, round: number): string =>
  join(reviewFolder(root, name), `round-${round}`);

/** A round's pack, as the command prints its path for the agents. */
export const packFile = (root: string, name: string, round: number): string =>
  slashes(join(roundFolder(root, name, round), "pack.md"));

/** Where a reviewer's answer is kept from the end of its agent until it is recorded. */
export const answerFile = (root: string, name: string, round: number, reviewer: string): string =>
  join(roundFolder(root, name, round), `${reviewer}.answer`);

/** Where a reviewer's report is once it is recorded. */
export const reportFile = (root: string, name: string, round: number, reviewer: string): string =>
  slashes(join(roundFolder(root, name, round), `${reviewer}.md`));

/**
 * The rounds of a change's review, in order, each with the reports recorded in it. A round whose record cannot be read
 * stops every command that reads the rounds: its folder holds the reviewers' reports, and only the person decides to
 * take it away, after which `honsha review` builds the round again.
 */
export function readRounds(root: string, name: string): Round[] {
  const folder = reviewFolder(root, name);
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .map((each) => Number(/^round-(\d+)$/.exec(each)?.[1] ?? 0))
    .filter((round) => round > 0 && existsSync(join(roundFolder(root, name, round), "meta.json")))
    .toSorted((one, other) => one - other)
    .map((round) => {
      const target = roundFolder(root, name, round);
      const again =
        `It is the record of round ${round} of the review: once its folder, ${slashes(target)}, is taken away, ` +
        "`honsha review` builds the round again, and the reports recorded in it go with the folder. Stop and tell the " +
        "person, whose decision it is.";
      const record = readRecord(join(target, "meta.json"), again, (value) => isRoundRecord(value, round));
      const reports: Round["reports"] = {};
      for (const reviewer of record.reviewers) {
        const file = reportFile(root, name, round, reviewer);
        if (existsSync(file)) reports[reviewer] = readFileSync(file, "utf8");
      }
      const { head, base, reviewers, asked, readers } = record;
      return { round, head, base, reviewers, asked, readers, reports };
    });
}
