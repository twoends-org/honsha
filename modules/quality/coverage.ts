// The gates of the project's own checks: the commands of `verify` and, where the profile asks for it, how many of the
// lines that a change adds its tests run. The commands run once for the same files.

import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { pathsOf } from "../../base/change.ts";
import { diffArgs, mustGit, tryGit } from "../../base/git.ts";
import type { Change, GateOutcome } from "../../base/module.ts";
import type { Log, Project } from "../../base/project.ts";
import { asCode, asPath } from "../../base/text.ts";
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
import { checkedOtherwise, settingsOf } from "./settings.ts";
import { keepChecks } from "./slow.ts";

const SHOWN = 20;

/**
 * The form of the diff is set here, whatever the person's own git is set to print: one that is not read would count no
 * line, and a change with no line to count passes.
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

function holdIgnored(root: string, report: string): void {
  if (!tryGit(root, "check-ignore", "--quiet", "--", report).ok) {
    throw new Error(
      `${asPath(report)}, which the profile names as the coverage report, is not ignored by git: a check writes it anew at every run, so it belongs in \`.gitignore\``,
    );
  }
}

export function verifyTook(milliseconds: number): string {
  const seconds = Math.round(milliseconds / 1000);
  return `\`verify\` took ${Math.floor(seconds / 60)}m ${seconds % 60}s, on the machine that ran it`;
}

/** A run that is stopped at `stopAt` is kept nowhere: it says nothing of the files, nor how long the checks take. */
export function checksGate(project: Project, log: Log, stopAt?: string): GateOutcome {
  const { root } = project;
  const { verify: commands, coverageReport: report } = settingsOf(project);
  const otherwise = checkedOtherwise(project);
  const proves = (took: number): string[] => [
    ...commands.map((command) => `${asCode(command)}: passed`),
    ...otherwise,
    verifyTook(took),
  ];
  for (const each of otherwise) log(`warning  ${each}: tell the person`);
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
  const run = runVerify(root, commands, log, { stopAt });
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

/** What the reviewers are told, since the checks run while they read. */
export function checksTold(project: Project): string[] {
  const { verify } = settingsOf(project);
  if (verify.length === 0) throw new Error(NO_COMMAND);
  return [
    ...verify.map(asCode),
    ...checkedOtherwise(project).map(
      (each) => `${each}: where nobody asked for that, or it checks less with no reason that you find, it is a finding`,
    ),
  ];
}

function readCoverage(root: string, path: string): Coverage | null {
  const file = join(root, path);
  return existsSync(file) ? parseLcov(readFileSync(file, "utf8"), root) : null;
}

function shown(items: string[]): string[] {
  return items.length > SHOWN ? [...items.slice(0, SHOWN), `and ${items.length - SHOWN} more`] : items;
}

function coverageSaid(found: ChangeCoverage, minimum: number): string {
  if (found.countedByReport === 0) return "the change adds no line that the coverage report counts";
  return `the tests run ${percentRun(found)}% of the ${found.countedByReport} lines that the change adds and the coverage report counts, and the profile asks for ${minimum}%`;
}

function missedSaid(found: ChangeCoverage): string[] {
  return shown(found.missed.map(([file, lines]) => `${asPath(file)} ${asRanges(lines)}`));
}

export function coverageTold(project: Project): string[] {
  const { coverageReport, coverageMinimum } = settingsOf(project);
  if (coverageReport === "") return [];
  holdIgnored(project.root, coverageReport);
  return [
    `coverage: the tests run ${coverageMinimum}% of the lines that the change adds, in the files that a test loads: one that none loads is counted nowhere`,
  ];
}

/** Null where the profile names no report. */
export function coverageGate(project: Project, change: Change): GateOutcome | null {
  const { root } = project;
  const { coverageReport: report, coverageMinimum } = settingsOf(project);
  if (report === "") return null;
  const coverage = readCoverage(root, report);
  if (coverage === null) {
    const problem = `no command of \`verify\` wrote ${asPath(report)}, which the profile names as the coverage report: have the command that runs the tests write it there, in LCOV`;
    return { line: "", problem, packed: [], proves: [] };
  }
  // A report in another format, or an empty one, would count none of the change's lines, and a change with none to
  // count passes.
  if (coverage.size === 0) {
    const problem = `${asPath(report)}, which the profile names as the coverage report (\`coverageReport\`), holds no record of LCOV, whose line \`SF:\` names a file and whose lines \`DA:\` count its lines: a report in another format counts nothing here. Have the command that runs the tests write it in LCOV`;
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
      : `not in the coverage report, which names other files of their kind: ${shown(found.unknown.map(asPath)).join(", ")}`;
  const problem = coverageReaches(found, coverageMinimum)
    ? null
    : `${said} (\`coverageMinimum\`). Run by no test: ${missed.join("; ")}. Add the tests first`;
  const passed = unknown === "" ? said : `${said}; ${unknown}`;
  return { line: `passed   coverage: ${passed}`, problem, packed, proves: [`coverage: ${passed}`] };
}
