// What the check before the end of a change leaves for the end, in the plugin's folder inside git's own: the commit
// that passed, with what its gates proved. Where the end waits for the person's yes, the
// session waits by its instructions: what stops a change that they do not want is their merge.

import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isObject, readRecord } from "../../base/json.ts";
import { stateFolder } from "../../base/project.ts";

const CHECKED = "checked-commit.json";

interface Checked {
  head: string;
  /** What the gates proved on it, one item each, without the hyphen: none where no gate ran there. */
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

/** This commit is ready for the person to answer on. */
export function markChecked(root: string, head: string, verified: string[] = [], ready = Date.now()): void {
  mkdirSync(stateFolder(root), { recursive: true });
  writeFileSync(join(stateFolder(root), CHECKED), `${JSON.stringify({ head, verified, ready })}\n`);
}

/** What the check left of this commit, or null where the last one that passed was on another, or none did. */
export function checkedOn(root: string, head: string): Checked | null {
  const file = join(stateFolder(root), CHECKED);
  if (!existsSync(file)) return null;
  const checked = readRecord(file, "Take it away and have the change checked again", isChecked);
  return checked.head === head ? checked : null;
}

/** A check begins, or the change has ended: what an earlier check proved belongs to no later commit. */
export function forgetChecked(root: string): void {
  rmSync(join(stateFolder(root), CHECKED), { force: true });
}
