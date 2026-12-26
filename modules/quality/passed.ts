// What a run of the project's checks passed, kept for the steps that come after it: the review, the check before the end
// and the publication of one change hold it to the same commands, which on the same files, on the same system, would say
// the same again. A run that failed, one on files that are not committed, and a record that cannot be read leave
// nothing to take: the commands run then.

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { git } from "../../base/git.ts";
import { isObject, readRecord } from "../../base/json.ts";
import { stateFolder } from "../../base/project.ts";

/** The key of the profile whose commands ran. */
export type Checks = "verify" | "verifyAtEnd";

/** What has to be the same for a run to say of a commit what another would. */
interface Ran {
  /** The files, by git's tree of the commit. */
  tree: string;
  commands: string[];
  /** The system that they ran on. */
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

const fileOf = (root: string, checks: Checks): string => join(stateFolder(root), `passed-${checks}.json`);

/** What a run here and now would be, or null where the folder does not hold a commit and nothing else. */
export function ranHere(root: string, commands: string[], reportAt: string): Ran | null {
  const tree = git(root, "rev-parse", "--verify", "--quiet", "HEAD^{tree}");
  if (tree === null || git(root, "status", "--porcelain") !== "") return null;
  return { tree, commands, platform: `${process.platform} ${process.arch}`, reportAt };
}

const isSame = (one: Ran, other: Ran): boolean =>
  one.tree === other.tree &&
  one.platform === other.platform &&
  one.reportAt === other.reportAt &&
  JSON.stringify(one.commands) === JSON.stringify(other.commands);

/** What passed already of this very run, its coverage report back in its place, or null where the commands have to run. */
export function takePassed(root: string, checks: Checks, run: Ran | null): Passed | null {
  const file = fileOf(root, checks);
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
 * Keeps a run that passed, begun as `run`. Nothing is kept where the folder holds something else by now, or where the
 * commands wrote no report and one is asked of them.
 */
export function keepPassed(root: string, checks: Checks, run: Ran | null, took: number): void {
  if (run === null) return;
  const now = ranHere(root, run.commands, run.reportAt);
  if (now === null || !isSame(now, run)) return;
  const report = run.reportAt === "" ? null : join(root, run.reportAt);
  if (report !== null && !existsSync(report)) return;
  const passed: Passed = { ...run, took, report: report === null ? "" : readFileSync(report, "utf8") };
  mkdirSync(stateFolder(root), { recursive: true });
  writeFileSync(fileOf(root, checks), `${JSON.stringify(passed)}\n`);
}

/** A run begins, or failed: what an earlier one passed is not to be taken after it. */
export function forgetPassed(root: string, checks: Checks): void {
  rmSync(fileOf(root, checks), { force: true });
}
