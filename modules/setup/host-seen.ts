// What the person's `honsha host apply` saw of the host's settings, and on which day, for the sessions, whose account
// the host shows less to. A session can write this record, so no gate and no guard may read it.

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
import { awaitedChecks } from "./settings.ts";

const RECORD = "host-seen.json";

/** A setting that was as the plugin wants it on that day. */
interface SeenSetting {
  day: string;
  /** Whom the host let pass a rule; absent where it did not show it to the person's account either. */
  passing?: string[];
}

export type Seen = Partial<Record<keyof Settings, SeenSetting>>;

interface SeenRecord {
  /** A hash of the origin, the default branch and the checks asked for there, since an address may hold a password. */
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

function markOf(project: Project): string {
  const { root, profile } = project;
  const checks = awaitedChecks(project);
  const of = [git(root, "remote", "get-url", "origin"), profile.defaultBranch, ...(checks.length > 0 ? [checks] : [])];
  return createHash("sha256").update(JSON.stringify(of)).digest("hex").slice(0, 16);
}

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

/** Gives what is wrong where it cannot write, and does not throw: what was set on the host stays set. */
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
