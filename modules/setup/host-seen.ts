// What the person's `honsha host apply` saw of the host's settings, with its day. A host shows some of them to whoever
// administers the repository alone, and the sessions work as an account that does not: what they are not shown they say by
// this record. It is in the plugin's folder inside git's own, in the part that every worktree of the clone shares, and is
// of one origin and one default branch: elsewhere it says nothing. A session can write there: the record tells the person
// how things stood, and no gate and no guard may read it.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isDay } from "../../base/days.ts";
import { git } from "../../base/git.ts";
import { isObject, readRecord, recordProblem } from "../../base/json.ts";
import type { Settings } from "../../base/module.ts";
import { isLine } from "../../base/profile.ts";
import { type Project, sharedStateFolder } from "../../base/project.ts";
import { slashes } from "../../base/text.ts";

const RECORD = "host-seen.json";

/** A setting that was as the plugin wants it, on a day that the host showed it. */
interface SeenSetting {
  day: string;
  /** Of a rule, whom the host let pass it. None is here where it did not show it to the person's account either. */
  passing?: string[];
}

export type Seen = Partial<Record<keyof Settings, SeenSetting>>;

interface SeenRecord {
  /** The origin and the branch that it is of, as a mark: an address may hold a password. */
  of: string;
  seen: Seen;
}

const isSeenSetting = (value: unknown): value is SeenSetting =>
  isObject(value) &&
  typeof value.day === "string" &&
  isDay(value.day) &&
  (value.passing === undefined || (Array.isArray(value.passing) && value.passing.every(isLine)));

const isSeenRecord = (value: unknown): value is SeenRecord & Record<string, unknown> =>
  isObject(value) &&
  typeof value.of === "string" &&
  isObject(value.seen) &&
  Object.values(value.seen).every(isSeenSetting);

const markOf = ({ root, profile }: Project): string =>
  createHash("sha256")
    .update(JSON.stringify([git(root, "remote", "get-url", "origin"), profile.defaultBranch]))
    .digest("hex")
    .slice(0, 16);

/** What was seen of this repository. `problem` says what is wrong with the record, and the way out. */
export function lastSeen(project: Project): { seen: Seen; problem?: string } {
  const file = join(sharedStateFolder(project.root), RECORD);
  if (!existsSync(file)) return { seen: {} };
  try {
    const { of, seen } = readRecord(file, "The person's next `honsha host apply` writes it anew", isSeenRecord);
    return { seen: of === markOf(project) ? seen : {} };
  } catch (error) {
    return { seen: {}, problem: recordProblem(file, error, "the person's next `honsha host apply` writes it anew") };
  }
}

/** Writes the record anew. Where it cannot, it gives what is wrong and the way out: what was set on the host stays set. */
export function recordSeen(project: Project, seen: Seen): string | undefined {
  const folder = sharedStateFolder(project.root);
  const file = join(folder, RECORD);
  try {
    mkdirSync(folder, { recursive: true });
    writeFileSync(file, `${JSON.stringify({ of: markOf(project), seen } satisfies SeenRecord)}\n`);
    return undefined;
  } catch (error) {
    const said = error instanceof Error ? error.message : String(error);
    return `${slashes(file)} cannot be written: ${said}. Take it away, and run this again`;
  }
}
