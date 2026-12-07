// What a change is measured by on the lines that it adds, on text alone: which lines those are, and how many of them
// the tests run, by a coverage report in LCOV. Nothing here knows a language: the project's own tools write the
// report, and the profile names it.

import { isAbsolute, relative, resolve } from "node:path";

/** For each file, by its path from the repository's root with forward slashes, the numbers of some of its lines. */
export type Lines = Map<string, Set<number>>;

/**
 * The lines that a change adds, read from what `git diff --unified=0` printed. A file whose name git had to quote is
 * left out.
 */
export function addedLines(diff: string): Lines {
  const added: Lines = new Map();
  let file: string | null = null;
  // The lines of the current hunk that are still to come: a line of content may itself begin with `+++` or `@@`.
  let body = 0;
  for (const line of diff.split("\n")) {
    if (body > 0) {
      if (!line.startsWith("\\")) body -= 1;
      continue;
    }
    if (line.startsWith("diff --git ")) file = null;
    else if (line.startsWith("+++ ")) file = /^\+\+\+ b\/(.+?)\t?\r?$/.exec(line)?.[1] ?? null;
    const hunk = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (hunk === null) continue;
    const came = Number(hunk[3] ?? 1);
    body = Number(hunk[1] ?? 1) + came;
    if (file === null || came === 0) continue;
    const lines = added.get(file) ?? new Set<number>();
    for (let number = Number(hunk[2]); number < Number(hunk[2]) + came; number += 1) lines.add(number);
    added.set(file, lines);
  }
  return added;
}

/** For each file of a coverage report, how many times each line that the report counts was run. */
export type Coverage = Map<string, Map<number, number>>;

/**
 * Reads a report in LCOV: `SF:` names a file, by its full path or from the folder where the tests ran, which is taken
 * to be the repository's root, and each `DA:<line>,<times>` a line of it that can run.
 */
export function parseLcov(text: string, root: string): Coverage {
  const coverage: Coverage = new Map();
  let lines: Map<number, number> | null = null;
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith("SF:")) {
      const named = line.slice(3).trim();
      const path = relative(root, isAbsolute(named) ? named : resolve(root, named)).replaceAll("\\", "/");
      lines = coverage.get(path) ?? new Map<number, number>();
      coverage.set(path, lines);
      continue;
    }
    const [, number, times] = /^DA:(\d+),(\d+)/.exec(line) ?? [];
    if (lines === null || number === undefined) continue;
    // A report that several runs wrote into names a file more than once.
    lines.set(Number(number), (lines.get(Number(number)) ?? 0) + Number(times));
  }
  return coverage;
}

export interface ChangeCoverage {
  /** The added lines that the report counts. */
  counted: number;
  /** Those among them that the tests ran. */
  run: number;
  /** The added lines that no test ran, by file. */
  missed: [string, number[]][];
  /** The files with added lines that the report does not name, though it names files of the same kind. */
  unknown: string[];
}

const kindOf = (path: string): string => /\.[^./]+$/.exec(path)?.[0] ?? "";

export function coverageOfChange(added: Lines, coverage: Coverage): ChangeCoverage {
  const known = new Set([...coverage.keys()].map(kindOf));
  const result: ChangeCoverage = { counted: 0, run: 0, missed: [], unknown: [] };
  for (const [file, lines] of added) {
    const times = coverage.get(file);
    if (times === undefined) {
      if (known.has(kindOf(file))) result.unknown.push(file);
      continue;
    }
    const counted = [...lines].filter((line) => times.has(line)).toSorted((one, other) => one - other);
    const missed = counted.filter((line) => times.get(line) === 0);
    result.counted += counted.length;
    result.run += counted.length - missed.length;
    if (missed.length > 0) result.missed.push([file, missed]);
  }
  return result;
}

/** Whether the tests run at least `minimum` in a hundred of the lines counted. A change with none to count passes. */
export function coverageReaches({ counted, run }: ChangeCoverage, minimum: number): boolean {
  return run * 100 >= minimum * counted;
}

/** The share of the lines counted that the tests ran, as a whole number that never says more than is so. */
export function percentRun({ counted, run }: ChangeCoverage): number {
  return counted === 0 ? 100 : Math.floor((run * 100) / counted);
}

/** Line numbers in order, as `3-5, 9`. */
export function asRanges(numbers: number[]): string {
  const ranges: [number, number][] = [];
  for (const number of numbers) {
    const last = ranges.at(-1);
    if (last !== undefined && number === last[1] + 1) last[1] = number;
    else ranges.push([number, number]);
  }
  return ranges.map(([from, to]) => (from === to ? `${from}` : `${from}-${to}`)).join(", ");
}
