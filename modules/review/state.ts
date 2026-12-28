// The rounds of a review as they are kept, in the plugin's folder inside git's own and never committed.

import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readRecord } from "../../base/json.ts";
import type { Asked } from "../../base/module.ts";
import { isThere } from "../../base/programs.ts";
import { stateFolder } from "../../base/project.ts";
import { type Checks, isChecks, isRoundRecord, type Round } from "./report.ts";
import { slashes } from "../../base/text.ts";

export const counted = (lines: number): string => `${lines} ${lines === 1 ? "line" : "lines"}`;

const TITLE_LIMIT = 100;

/**
 * The first line of the request, which `honsha publish` gives to the commit that goes out: the reviewers read it with
 * the rest, so no message goes out unread. Throws where that line is no title.
 */
export function titleOf(sections: Asked["sections"]): string {
  const [title = "", next = ""] = (sections[0]?.[1] ?? "").trim().split(/\r?\n/);
  const wrong =
    title === ""
      ? "there is none"
      : title.length > TITLE_LIMIT
        ? `its first line is ${title.length} characters long`
        : next.trim() !== ""
          ? "its second line is not empty"
          : null;
  if (wrong !== null)
    throw new Error(
      `what the person asked opens with the title of the change, in the form of the project's commit messages: one line of ${TITLE_LIMIT} characters at most, and an empty one after it. Here ${wrong}. The title is the message of the commit that goes out: write it again with \`honsha review ask\``,
    );
  return title;
}

const reviewFolder = (root: string, name: string): string => join(stateFolder(root), "review", name);

export const roundFolder = (root: string, name: string, round: number): string =>
  join(reviewFolder(root, name), `round-${round}`);

export const packFile = (root: string, name: string, round: number): string =>
  slashes(join(roundFolder(root, name, round), "pack.md"));

/** Where a reviewer's answer is kept from the end of its agent until it is recorded. */
export const answerFile = (root: string, name: string, round: number, reviewer: string): string =>
  join(roundFolder(root, name, round), `${reviewer}.answer`);

export const reportFile = (root: string, name: string, round: number, reviewer: string): string =>
  slashes(join(roundFolder(root, name, round), `${reviewer}.md`));

const checksFile = (root: string, name: string, round: number): string =>
  join(roundFolder(root, name, round), "checks.json");

export const writeChecks = (root: string, name: string, round: number, checks: Checks): void =>
  writeFileSync(checksFile(root, name, round), `${JSON.stringify(checks, null, 2)}\n`);

const runningFile = (root: string, name: string): string => join(reviewFolder(root, name), "checks-running");

/** A run that was ended leaves its file, so the process is looked for too. */
export function checksRunning(root: string, name: string): boolean {
  const file = runningFile(root, name);
  const pid = existsSync(file) ? Number(readFileSync(file, "utf8")) : 0;
  return pid > 0 && isThere(pid);
}

/** Two runs at once would write one log and one coverage report, and each could fail for what the other did. */
export function runAlone<T>(root: string, name: string, run: () => T): T {
  const file = runningFile(root, name);
  if (checksRunning(root, name))
    throw new Error(
      `the checks of this change are running already: wait for their end. Where nothing runs them, take ${slashes(file)} away`,
    );
  writeFileSync(file, String(process.pid));
  try {
    return run();
  } finally {
    rmSync(file, { force: true });
  }
}

/** Gives how many milliseconds went by. */
export function pause(ms: number): number {
  const from = Date.now();
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  return Date.now() - from;
}

/** Where it is there, the round failed and nobody waits for its checks. */
export const stopFile = (root: string, name: string, round: number): string =>
  join(roundFolder(root, name, round), "checks-stop");

/** Ending a command with all that it started takes a second or two, and longer where the machine is busy. */
const STOPPING_MS = 20_000;

/**
 * Waits for the end of the checks, which read the folder that is changed next. The file is written where none run too: a
 * run that is just beginning finds it. Gives whether they ended.
 */
export function stopChecks(root: string, name: string, round: number, wait = pause): boolean {
  writeFileSync(stopFile(root, name, round), "");
  let left = STOPPING_MS;
  while (left > 0 && checksRunning(root, name)) left -= wait(100);
  return !checksRunning(root, name);
}

/** `at` is when the last reviewer answered, and `took` how long after the round was built, in milliseconds. */
export function answeredIn(
  root: string,
  name: string,
  { round, reports }: Pick<Round, "round" | "reports">,
): { at: string; took: number } {
  const answered = Object.keys(reports).map((reviewer) => statSync(reportFile(root, name, round, reviewer)).mtimeMs);
  const last = Math.max(...answered);
  const packed = statSync(join(roundFolder(root, name, round), "meta.json")).mtimeMs;
  return { at: new Date(last).toISOString(), took: Math.max(0, Math.round(last - packed)) };
}

function readChecks(root: string, name: string, round: number): Checks | null {
  const file = checksFile(root, name, round);
  if (!existsSync(file)) return null;
  return readRecord(file, "Take it away and run `honsha review checks` again", isChecks);
}

/**
 * Throws on a round whose record cannot be read, which stops every command that reads the rounds: its folder holds the
 * reviewers' reports, and only the person decides to take it away.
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
      return { round, head, base, reviewers, asked, readers, reports, checks: readChecks(root, name, round) };
    });
}
