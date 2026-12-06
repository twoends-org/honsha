// What one work is measured by on the lines that its change adds, where the project's profile asks for it: how many
// of them the tests run, which the work must reach before it is reviewed and before it closes, and which of them are
// written elsewhere too, which the reviewer judges, since two places can be alike for a reason.

import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import {
  addedLines,
  asRanges,
  coverageOfChange,
  coverageReaches,
  DUPLICATE_LINES,
  duplicateLine,
  findDuplicates,
  parseLcov,
  percentRun,
  type ChangeCoverage,
  type Coverage,
  type Lines,
} from "../lib/changed.ts";
import { mustGit, tryGit } from "../lib/git.ts";
import type { Log, Project } from "../lib/project.ts";
import { runVerify, type VerifyRun } from "../lib/verify.ts";
import { REVIEWED, WORK_FOLDER } from "../lib/work.ts";

/** How many files, or duplicates, a list names before it says how many more there are. */
const SHOWN = 20;

/** The lines that the commits after `base` add, the work's files apart. */
export function linesAdded(root: string, base: string): Lines {
  const diff = mustGit(
    root,
    "-c",
    "core.quotepath=false",
    "diff",
    "--unified=0",
    "--no-renames",
    "--no-color",
    "--no-ext-diff",
    "--no-textconv",
    base,
    "HEAD",
    "--",
    ...REVIEWED,
  );
  return addedLines(diff);
}

/**
 * Runs the project's checks so that the coverage report, where the profile names one, is this run's: the report of an
 * earlier run is removed first. It has to be a file that git ignores, since a check writes it anew every time.
 */
export function verifyAfresh({ root, profile }: Project, log: Log): VerifyRun {
  const report = profile.coverageReport;
  if (report !== "") {
    if (!tryGit(root, "check-ignore", "--quiet", "--", report).ok) {
      throw new Error(
        `${report}, which the profile names as the coverage report, is not ignored by git: a check writes it anew at every run, so it belongs in \`.gitignore\``,
      );
    }
    rmSync(join(root, report), { force: true });
  }
  return runVerify(root, profile.verify, log);
}

/** The coverage report at `path`, or null where no file is there. */
export function readCoverage(root: string, path: string): Coverage | null {
  const file = join(root, path);
  return existsSync(file) ? parseLcov(readFileSync(file, "utf8"), root) : null;
}

function shown(items: string[]): string[] {
  return items.length > SHOWN ? [...items.slice(0, SHOWN), `and ${items.length - SHOWN} more`] : items;
}

function coverageSaid(found: ChangeCoverage, minimum: number): string {
  if (found.counted === 0) return "the change adds no line that the coverage report counts";
  return `the tests run ${percentRun(found)}% of the ${found.counted} lines that the change adds and the coverage report counts, and the profile asks for ${minimum}%`;
}

function missedSaid(found: ChangeCoverage): string[] {
  return shown(found.missed.map(([file, lines]) => `${file} ${asRanges(lines)}`));
}

export interface WorkCoverage {
  /** What it says to whoever runs the command, where it does not block. */
  line: string;
  /** Why the work cannot go on, or null where the lines that it adds are run enough. */
  problem: string | null;
  /** What it says to the reviewers, one line each. */
  packed: string[];
  /** A line of the work's `Verification`. */
  verified: string;
}

/**
 * Holds the lines that a work adds to `base` to the profile's coverage, by the report that the checks just wrote, or
 * says nothing where the profile names no report.
 */
export function workCoverage({ root, profile }: Project, base: string): WorkCoverage | null {
  const report = profile.coverageReport;
  if (report === "") return null;
  const coverage = readCoverage(root, report);
  if (coverage === null) {
    const problem = `no command of \`verify\` wrote ${report}, which the profile names as the coverage report: have the command that runs the tests write it there, in LCOV`;
    return { line: "", problem, packed: [], verified: "" };
  }
  const found = coverageOfChange(linesAdded(root, base), coverage);
  const said = coverageSaid(found, profile.coverageMinimum);
  const missed = missedSaid(found);
  const packed = [`coverage: ${said}`, ...missed.map((each) => `run by no test: ${each}`)];
  if (found.unknown.length > 0) {
    packed.push(
      `not in the coverage report, which names other files of their kind: ${shown(found.unknown).join(", ")}. A test's own ` +
        "file is often left out of a report; any other is code that no test loaded",
    );
  }
  const problem = coverageReaches(found, profile.coverageMinimum)
    ? null
    : `${said} (\`coverageMinimum\`). Run by no test: ${missed.join("; ")}`;
  return { line: `passed   coverage: ${said}`, problem, packed, verified: `- coverage: ${said}` };
}

/** The files that git tracks under `paths`, by path and text. A file that is not text is left out. */
export function trackedTexts(root: string, paths: string[]): Map<string, string> {
  const listed = mustGit(
    root,
    "-c",
    "core.quotepath=false",
    "ls-files",
    "-z",
    "--",
    ...paths,
    `:(exclude)${WORK_FOLDER}`,
  );
  const texts = new Map<string, string>();
  for (const file of listed.split("\0").filter((each) => each !== "")) {
    if (!existsSync(join(root, file))) continue;
    const text = readFileSync(join(root, file), "utf8");
    if (!text.includes("\0")) texts.set(file, text);
  }
  return texts;
}

/**
 * The duplicates among the lines that a work adds to `base`, as lines for the reviewers, or none where the profile
 * names no place to read for them.
 */
export function workDuplicates({ root, profile }: Project, base: string): string[] {
  if (profile.duplicates.length === 0) return [];
  const found = findDuplicates(trackedTexts(root, profile.duplicates), linesAdded(root, base)).map(duplicateLine);
  const where = `under ${profile.duplicates.join(", ")}, rows of ${DUPLICATE_LINES} lines or more that the change adds and that are written elsewhere too`;
  return found.length === 0
    ? [`duplicates: none ${where}`]
    : [`duplicates ${where}:`, ...shown(found).map((each) => `duplicate: ${each}`)];
}
