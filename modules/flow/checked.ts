// The mark that `honsha work check` leaves for `honsha work close`: the commit that passed, with what its gates proved.
// It does not hold the person's yes, for which the session waits by its instructions: what stops a change that they do
// not want is their merge.

import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isObject, readRecord } from "../../base/json.ts";
import { stateFolder } from "../../base/project.ts";

const CHECKED = "checked-commit.json";

interface Checked {
  head: string;
  /** What the gates proved, one list item each without its hyphen; empty where no gate ran. */
  verified: string[];
  /** When it was ready for the person, in milliseconds. */
  ready: number;
}

const isChecked = (value: unknown): value is Checked =>
  isObject(value) &&
  typeof value.head === "string" &&
  typeof value.ready === "number" &&
  Array.isArray(value.verified) &&
  value.verified.every((line) => typeof line === "string");

export function markChecked(root: string, head: string, verified: string[] = [], ready = Date.now()): void {
  mkdirSync(stateFolder(root), { recursive: true });
  writeFileSync(join(stateFolder(root), CHECKED), `${JSON.stringify({ head, verified, ready })}\n`);
}

export function checkedOn(root: string, head: string): Checked | null {
  const file = join(stateFolder(root), CHECKED);
  if (!existsSync(file)) return null;
  const checked = readRecord(file, "Take it away and have the change checked again", isChecked);
  return checked.head === head ? checked : null;
}

export function forgetChecked(root: string): void {
  rmSync(join(stateFolder(root), CHECKED), { force: true });
}
