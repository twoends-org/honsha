// How long the checks, the rounds of a review and the publications of a repository took, kept on this machine alone, to
// see when they get worse and to compare projects. No word of a finding is kept.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Severity } from "./findings.ts";
import { isObject, recordProblem } from "./json.ts";
import { type Log, projectAt, sharedStateFolder } from "./project.ts";
import { slashes } from "./text.ts";

interface Time {
  /** When it ended, in ISO 8601. */
  at: string;
  /** In milliseconds. */
  took: number;
  platform: string;
}

export interface ChecksTime extends Time {
  what: "checks";
  key: "verify";
  commands: string[];
  passed: boolean;
  /** What an earlier run passed was taken in place of one: `took` is then that run's. */
  reused: boolean;
}

/**
 * From the pack of the round to its last reviewer's answer. The checks that run meanwhile have entries of their own.
 */
interface ReviewTime extends Time {
  what: "review";
  change: string;
  round: number;
  /** Whether each reviewer passed the change. */
  passed: boolean;
  findings: Record<Severity, number>;
}

/** From the start of the command to its push. */
interface PublishTime extends Time {
  what: "publish";
  change: string;
  rounds: number;
}

type Kept = ChecksTime | ReviewTime | PublishTime;
/** Where no `at` is given, the time ended as it is kept. */
export type New<T> = T extends Kept ? Omit<T, "at" | "platform"> & { at?: string } : never;

const MOST_KEPT = 500;

export const PLATFORM = `${process.platform} ${process.arch}`;

const isNumber = (value: unknown): value is number => typeof value === "number" && value >= 0;

function isKept(value: unknown): value is Kept {
  if (!isObject(value) || typeof value.at !== "string" || typeof value.platform !== "string" || !isNumber(value.took))
    return false;
  if (value.what === "checks") {
    const { key, commands, passed, reused } = value;
    return (
      typeof key === "string" && Array.isArray(commands) && typeof passed === "boolean" && typeof reused === "boolean"
    );
  }
  if (typeof value.change !== "string") return false;
  if (value.what === "publish") return isNumber(value.rounds);
  const { what, round, passed, findings } = value;
  return (
    what === "review" &&
    isNumber(round) &&
    typeof passed === "boolean" &&
    isObject(findings) &&
    [findings.critical, findings.high, findings.medium, findings.low].every(isNumber)
  );
}

const fileOf = (root: string): string => join(sharedStateFolder(root), "times.jsonl");

const saidOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const linesOf = (file: string): string[] =>
  existsSync(file)
    ? readFileSync(file, "utf8")
        .split("\n")
        .filter((line) => line !== "")
    : [];

function parsed(line: string): Kept | null {
  try {
    const value: unknown = JSON.parse(line);
    return isKept(value) ? value : null;
  } catch {
    return null;
  }
}

/**
 * Where it cannot keep the time it says so, and stops nothing. The file is replaced whole, so none is found half
 * written; of two runs that end at once in two worktrees one time may be lost, and nothing stands on it.
 */
export function keepTime(root: string, time: New<Kept>, log: Log): void {
  const file = fileOf(root);
  // One name for all: a draft that could not take the file's place is written over by the next.
  const draft = `${file}.draft`;
  try {
    mkdirSync(sharedStateFolder(root), { recursive: true });
    const lines = linesOf(file);
    const line = JSON.stringify({ at: new Date().toISOString(), platform: PLATFORM, ...time });
    writeFileSync(draft, `${[...lines.slice(1 - MOST_KEPT), line].join("\n")}\n`);
    renameSync(draft, file);
  } catch (error) {
    log(`warning  how long this took is not kept in ${slashes(file)}: ${saidOf(error)}`);
  }
}

/** Leaves out the lines that cannot be read, and throws where the file cannot be. */
export const keptTimes = (root: string): Kept[] =>
  linesOf(fileOf(root))
    .map(parsed)
    .filter((time) => time !== null);

export function times(folder: string, log: Log): void {
  const file = fileOf(projectAt(folder).root);
  let lines: string[];
  try {
    lines = linesOf(file);
  } catch (error) {
    throw new Error(recordProblem(file, error, "the next run of the checks writes it anew"), { cause: error });
  }
  const read = lines.map(parsed).filter((time) => time !== null);
  for (const time of read) log(JSON.stringify(time));
  if (read.length < lines.length) log(JSON.stringify({ what: "unread", lines: lines.length - read.length }));
}
