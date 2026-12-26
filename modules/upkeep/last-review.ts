// The record of the last review of a project's upkeep: its day, and the commit that it read, from which the next one
// starts. A review changes no file of the project and leaves no report, so the record is in the plugin's folder inside
// git's own, in the part that every worktree of the clone shares. `honsha upkeep record` alone writes it, once a review
// is done; the start of a session and `honsha doctor` read it to say whether the next one is due.

import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { daysBetween, inDays, isDay } from "../../base/days.ts";
import { isObject, readRecord } from "../../base/json.ts";
import { sharedStateFolder } from "../../base/project.ts";
import { slashes } from "../../base/text.ts";

const RECORD = "upkeep-review.json";

interface UpkeepReview {
  /** The day that the review was done, as `2026-12-22`. */
  date: string;
  /** The commit of the default branch that the review read: the next one reads what came after it. */
  commit: string;
}

/** What this clone holds of the last review. `problem` says what is wrong with a record, and the way out. */
type LastUpkeepReview =
  ({ state: "made" } & UpkeepReview) | { state: "never" } | { state: "unreadable"; problem: string };

/** The way out of a record that is wrong, as a sentence. */
export const REWRITTEN = "The next review writes it anew";

const isCommit = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{40,}$/.test(value);

const isReview = (value: unknown): value is UpkeepReview =>
  isObject(value) &&
  typeof value.date === "string" &&
  /^\d{4}-\d{2}-\d{2}$/.test(value.date) &&
  isDay(value.date) &&
  isCommit(value.commit);

/** The review is done: what it read is what the next one starts after. */
export function recordUpkeepReview(root: string, review: UpkeepReview): void {
  const folder = sharedStateFolder(root);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, RECORD), `${JSON.stringify(review)}\n`);
}

/**
 * The last review, by the record of this clone. One that cannot be read is given with what is wrong, and stops no
 * reader: the start of a session goes on, and `honsha doctor` says it.
 */
export function lastUpkeepReview(root: string): LastUpkeepReview {
  const file = join(sharedStateFolder(root), RECORD);
  if (!existsSync(file)) return { state: "never" };
  try {
    const { date, commit } = readRecord(file, REWRITTEN, isReview);
    return { state: "made", date, commit };
  } catch (error) {
    const said = error instanceof Error ? error.message : String(error);
    // What the file system refuses has a code, and names neither the file nor the way out: there the next review could
    // not write the record either, as over a folder in its place.
    const refused = error instanceof Error && "code" in error;
    const shown = slashes(file);
    return {
      state: "unreadable",
      problem: refused ? `${shown} cannot be read: ${said}. Take it away: the next review writes it anew` : said,
    };
  }
}

const due = (why: string): string[] => [`Upkeep due (${why}). Tell the person: \`/honsha:upkeep\` starts it.`];

/**
 * The line of the start context that says that a review of the upkeep is due, or none while the last one is current:
 * `days` is for how long the profile has it so. One dated after today is `honsha doctor`'s to say.
 */
export function upkeepDueLine(last: LastUpkeepReview, days: number, today: string): string[] {
  if (last.state === "never") return due("never made");
  if (last.state === "unreadable") return due("record unreadable");
  const age = daysBetween(last.date, today);
  return age < days ? [] : due(`${inDays(age)} old`);
}
