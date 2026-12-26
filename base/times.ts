// How long the checks, the rounds of a review and the publications took in a repository, kept on this machine alone, for
// a session to see when they get worse and for whoever compares one project with another. No word of a finding is kept.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Severity } from "./findings.ts";
import { isObject, recordProblem } from "./json.ts";
import { type Log, projectAt, sharedStateFolder } from "./project.ts";
import { slashes } from "./text.ts";

interface Time {
  /** When it ended, in ISO 8601. */
  at: string;
  /** How long it took, in milliseconds. */
  took: number;
  /** The system and the processor that it ran on. */
  platform: string;
}

/** A run of the project's checks. */
export interface ChecksTime extends Time {
  what: "checks";
  /** The key of the profile whose commands ran. */
  key: "verify";
  commands: string[];
  passed: boolean;
  /** Whether what an earlier run passed was taken in place of one: `took` is then that run's. */
  reused: boolean;
}

/**
 * The reviewers of a round, from its pack to the last of their answers. The checks of the round run meanwhile, may run
 * again, and have entries of their own.
 */
interface ReviewTime extends Time {
  what: "review";
  change: string;
  round: number;
  /** Whether each reviewer passed the change. */
  passed: boolean;
  findings: Record<Severity, number>;
}

/** A change that went out, from the start of the command to its push. */
interface PublishTime extends Time {
  what: "publish";
  change: string;
  rounds: number;
}

type Kept = ChecksTime | ReviewTime | PublishTime;
/** What a command gives of a time: it ends as it is kept, where no `at` says when it did. */
export type New<T> = T extends Kept ? Omit<T, "at" | "platform"> & { at?: string } : never;

/** How many are kept: the oldest go. */
const MOST = 500;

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

/** What a line holds, or null where it is not as the plugin writes it. */
function parsed(line: string): Kept | null {
  try {
    const value: unknown = JSON.parse(line);
    return isKept(value) ? value : null;
  } catch {
    return null;
  }
}

/**
 * Keeps a time. Where that cannot be done it says so, and stops nothing. The file is written whole beside the one that is
 * there and takes its place, so none is found half written. Of two that end at the same moment, in two worktrees, one may
 * be lost: a time is no state that anything stands on.
 */
export function keepTime(root: string, time: New<Kept>, log: Log): void {
  const file = fileOf(root);
  // One name for all: a draft that could not take the file's place is written over by the next.
  const draft = `${file}.draft`;
  try {
    mkdirSync(sharedStateFolder(root), { recursive: true });
    const lines = linesOf(file);
    const line = JSON.stringify({ at: new Date().toISOString(), platform: PLATFORM, ...time });
    writeFileSync(draft, `${[...lines.slice(1 - MOST), line].join("\n")}\n`);
    renameSync(draft, file);
  } catch (error) {
    log(`warning  how long this took is not kept in ${slashes(file)}: ${saidOf(error)}`);
  }
}

/** What is kept, in the order in which it was: the lines that cannot be read are left out. It throws where the file cannot be. */
export const keptTimes = (root: string): Kept[] =>
  linesOf(fileOf(root))
    .map(parsed)
    .filter((time) => time !== null);

/** `honsha times`: prints what is kept, one JSON object a line, in the order in which they were kept. */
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
