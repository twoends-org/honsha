// The record of the last review of a project's upkeep: its day, and the commit from which the next one starts. A review
// changes no file of the project, so the record is in the plugin's folder inside git's own, which every worktree of the
// clone shares.

import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { daysBetween, inDays, isDay } from "../../base/days.ts";
import { isObject, readRecord, recordProblem } from "../../base/json.ts";
import { sharedStateFolder } from "../../base/project.ts";

const RECORD = "upkeep-review.json";

interface UpkeepReview {
  /** As `2026-12-22`. */
  date: string;
  commit: string;
}

type LastUpkeepReview =
  ({ state: "made" } & UpkeepReview) | { state: "never" } | { state: "unreadable"; problem: string };

export const REWRITTEN = "The next review writes it anew";

const isCommit = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{40,}$/.test(value);

const isReview = (value: unknown): value is UpkeepReview =>
  isObject(value) &&
  typeof value.date === "string" &&
  /^\d{4}-\d{2}-\d{2}$/.test(value.date) &&
  isDay(value.date) &&
  isCommit(value.commit);

export function recordUpkeepReview(root: string, review: UpkeepReview): void {
  const folder = sharedStateFolder(root);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, RECORD), `${JSON.stringify(review)}\n`);
}

/** A record that cannot be read does not throw, so that the start of a session goes on. */
export function lastUpkeepReview(root: string): LastUpkeepReview {
  const file = join(sharedStateFolder(root), RECORD);
  if (!existsSync(file)) return { state: "never" };
  try {
    const { date, commit } = readRecord(file, REWRITTEN, isReview);
    return { state: "made", date, commit };
  } catch (error) {
    return { state: "unreadable", problem: recordProblem(file, error, "the next review writes it anew") };
  }
}

const due = (why: string): string[] => [`Upkeep due (${why}). Tell the person: \`/honsha:upkeep\` starts it.`];

/** None for a review dated after today: `honsha doctor` says that. */
export function upkeepDueLine(last: LastUpkeepReview, days: number, today: string): string[] {
  if (last.state === "never") return due("never made");
  if (last.state === "unreadable") return due("record unreadable");
  const age = daysBetween(last.date, today);
  return age < days ? [] : due(`${inDays(age)} old`);
}
