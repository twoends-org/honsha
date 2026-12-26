// The gates of the project's own checks: the commands of `verify` and, where the profile asks for it, how many of the
// lines that a change adds its tests run. The commands run once for the same files.

import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { pathsOf } from "../../base/change.ts";
import { diffArgs, mustGit, tryGit } from "../../base/git.ts";
import type { Change, Passed } from "../../base/module.ts";
import type { Log, Project } from "../../base/project.ts";
import { shownName } from "../../base/text.ts";
import { keepChecks } from "../../base/times.ts";
import {
  addedLines,
  asRanges,
  type ChangeCoverage,
  type Coverage,
  coverageOfChange,
  coverageReaches,
  type Lines,
  parseLcov,
  percentRun,
} from "./changed.ts";
import { forgetPassed, keepPassed, ranHere, takePassed } from "./passed.ts";
import { NO_COMMAND, runVerify } from "./run.ts";
import { settingsOf } from "./settings.ts";

/** How many files a list names before it says how many more there are. */
const SHOWN = 20;

/**
 * The lines that a change adds, the author's account apart. The diff is asked for in the one form that is
 * read here, whatever the person's own git is set to print: a form that is not read would count no line, and a change
 * with no line to count passes.
 */
function linesAdded(root: string, change: Change): Lines {
  const args = diffArgs(
    root,
    "--unified=0",
    "--inter-hunk-context=0",
    "--src-prefix=a/",
    "--dst-prefix=b/",
    "--no-renames",
    change.base,
    "HEAD",
    "--",
    ...pathsOf(change),
  );
  return addedLines(mustGit(root, ...args));
}

/** The coverage report has to be a file that git ignores, since a check writes it anew every time. */
function holdIgnored(root: string, report: string): void {
  if (!tryGit(root, "check-ignore", "--quiet", "--", report).ok) {
    throw new Error(
      `${report}, which the profile names as the coverage report, is not ignored by git: a check writes it anew at every run, so it belongs in \`.gitignore\``,
    );
  }
}

/**
 * How long the checks took together. It is the time of one machine, which another would not take: a reader compares it
 * with the same machine's alone.
 */
export function verifyTook(milliseconds: number): string {
  const seconds = Math.round(milliseconds / 1000);
  return `\`verify\` took ${Math.floor(seconds / 60)}m ${seconds % 60}s, on the machine that ran it`;
}

/** Holds the commit that is there to the project's checks, by what they passed on the same files already or by a run. */
export function checksGate(project: Project, log: Log): Passed {
  const { root } = project;
  const { verify: commands, coverageReport: report } = settingsOf(project);
  const proves = (took: number): string[] => [...commands.map((command) => `\`${command}\`: passed`), verifyTook(took)];
  const here = ranHere(root, commands, report);
  const before = takePassed(root, here);
  if (before !== null) {
    for (const command of commands) log(`passed   ${command} (before, on these same files: it is not run again)`);
    keepChecks(root, { key: "verify", commands, took: before.took, passed: true, reused: true }, log);
    return { line: "", problem: null, packed: [], proves: proves(before.took) };
  }
  forgetPassed(root);
  if (report !== "") {
    // The report of an earlier run is no report of this one.
    holdIgnored(root, report);
    rmSync(join(root, report), { force: true });
  }
  const started = Date.now();
  const run = runVerify(root, commands, log);
  const took = Date.now() - started;
  keepChecks(root, { key: "verify", commands, took, passed: run.passed, reused: false }, log);
  // Each command said how it ended as it ran.
  if (!run.passed) {
    const problem = "the project's checks fail on this commit. Correct the change until they pass";
    return { line: "", problem, packed: [], proves: [] };
  }
  keepPassed(root, here, took);
  return { line: "", problem: null, packed: [], proves: proves(took) };
}

/** What the reviewers are told of the checks that run while they read. A project that names none is told so first. */
export function checksHeld(project: Project): string[] {
  const { verify } = settingsOf(project);
  if (verify.length === 0) throw new Error(NO_COMMAND);
  return verify.map((command) => `\`${command}\``);
}

/** The coverage report at `path`, or null where no file is there. */
function readCoverage(root: string, path: string): Coverage | null {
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
  return shown(found.missed.map(([file, lines]) => `${shownName(file)} ${asRanges(lines)}`));
}

/** What the reviewers are told of the coverage, which is measured while they read. */
export function coverageHeld(project: Project): string[] {
  const { coverageReport, coverageMinimum } = settingsOf(project);
  if (coverageReport === "") return [];
  holdIgnored(project.root, coverageReport);
  return [
    `coverage: the tests run ${coverageMinimum}% of the lines that the change adds, in the files that a test loads: one that none loads is counted nowhere`,
  ];
}

/**
 * Holds the lines that a change adds to the profile's coverage, by the report that the checks just wrote, or
 * says nothing where the profile names no report. A report that no command wrote, or that holds no record of LCOV,
 * is a problem and never a pass.
 */
export function coverageGate(project: Project, change: Change): Passed | null {
  const { root } = project;
  const { coverageReport: report, coverageMinimum } = settingsOf(project);
  if (report === "") return null;
  const coverage = readCoverage(root, report);
  if (coverage === null) {
    const problem = `no command of \`verify\` wrote ${report}, which the profile names as the coverage report: have the command that runs the tests write it there, in LCOV`;
    return { line: "", problem, packed: [], proves: [] };
  }
  // A report in another format, or an empty one, names no file: read as it is, it would count none of the change's
  // lines, and a change with none to count passes.
  if (coverage.size === 0) {
    const problem = `${report}, which the profile names as the coverage report (\`coverageReport\`), holds no record of LCOV, whose line \`SF:\` names a file and whose lines \`DA:\` count its lines: a report in another format counts nothing here. Have the command that runs the tests write it in LCOV`;
    return { line: "", problem, packed: [], proves: [] };
  }
  const found = coverageOfChange(linesAdded(root, change), coverage);
  const said = coverageSaid(found, coverageMinimum);
  const missed = missedSaid(found);
  const packed = missed.map((each) => `run by no test: ${each}`);
  // A file that the report does not name counts for nothing, so the gate passes it: it is said wherever the gate
  // says that it passed.
  const unknown =
    found.unknown.length === 0
      ? ""
      : `not in the coverage report, which names other files of their kind: ${shown(found.unknown.map(shownName)).join(", ")}`;
  const problem = coverageReaches(found, coverageMinimum)
    ? null
    : `${said} (\`coverageMinimum\`). Run by no test: ${missed.join("; ")}. Add the tests first`;
  const passed = unknown === "" ? said : `${said}; ${unknown}`;
  return { line: `passed   coverage: ${passed}`, problem, packed, proves: [`coverage: ${passed}`] };
}
