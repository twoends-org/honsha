// What a run of the project's checks passed, kept so that the review, the check before the end and the publication of
// one change do not run the same commands again on the same files and the same system. A run that failed, or on files
// that are not committed, leaves nothing to take.

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { git } from "../../base/git.ts";
import { isObject, readRecord } from "../../base/json.ts";
import { stateFolder } from "../../base/project.ts";
import { PLATFORM } from "../../base/times.ts";

interface Ran {
  /** The files, by git's tree of the commit. */
  tree: string;
  commands: string[];
  platform: string;
  /** The place of the coverage report that they wrote, or empty where none is asked of them. */
  reportAt: string;
}

export interface Passed extends Ran {
  /** How long they took together, in milliseconds. */
  took: number;
  /** The coverage report as they left it: its file may have been written over since. */
  report: string;
}

const isPassed = (value: unknown): value is Passed =>
  isObject(value) &&
  Array.isArray(value.commands) &&
  [value.tree, value.platform, value.reportAt, value.report].every((each) => typeof each === "string") &&
  typeof value.took === "number";

const fileOf = (root: string): string => join(stateFolder(root), "passed-verify.json");

/** Null where the folder holds no commit, or anything that is not committed. */
export function ranHere(root: string, commands: string[], reportAt: string): Ran | null {
  const tree = git(root, "rev-parse", "--verify", "--quiet", "HEAD^{tree}");
  if (tree === null || git(root, "status", "--porcelain") !== "") return null;
  return { tree, commands, platform: PLATFORM, reportAt };
}

const isSame = (one: Ran, other: Ran): boolean =>
  one.tree === other.tree &&
  one.platform === other.platform &&
  one.reportAt === other.reportAt &&
  JSON.stringify(one.commands) === JSON.stringify(other.commands);

/** Writes the coverage report of that run back in its place. Null where the commands have to run. */
export function takePassed(root: string, run: Ran | null): Passed | null {
  const file = fileOf(root);
  if (run === null || !existsSync(file)) return null;
  let passed: Passed;
  try {
    passed = readRecord(file, "The checks run again", isPassed);
  } catch {
    // It stops nothing: the run that follows writes it anew.
    return null;
  }
  if (!isSame(passed, run)) return null;
  if (run.reportAt !== "") {
    mkdirSync(dirname(join(root, run.reportAt)), { recursive: true });
    writeFileSync(join(root, run.reportAt), passed.report);
  }
  return passed;
}

/**
 * Keeps nothing where the folder changed since `run` was read, or where the commands did not write the report that is
 * asked of them.
 */
export function keepPassed(root: string, run: Ran | null, took: number): void {
  if (run === null) return;
  const now = ranHere(root, run.commands, run.reportAt);
  if (now === null || !isSame(now, run)) return;
  const report = run.reportAt === "" ? null : join(root, run.reportAt);
  if (report !== null && !existsSync(report)) return;
  const passed: Passed = { ...run, took, report: report === null ? "" : readFileSync(report, "utf8") };
  mkdirSync(stateFolder(root), { recursive: true });
  writeFileSync(fileOf(root), `${JSON.stringify(passed)}\n`);
}

export function forgetPassed(root: string): void {
  rmSync(fileOf(root), { force: true });
}
