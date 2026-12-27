// Which lines a change adds, and how many of them the tests run by a coverage report in LCOV, on text alone. Nothing
// here knows a language: the project's own tools write the report.

import { isAbsolute, relative, resolve } from "node:path";
import { slashes } from "../../base/text.ts";

/** Line numbers by file, whose path is from the repository's root with forward slashes. */
export type Lines = Map<string, Set<number>>;

/**
 * Git quotes a name that holds a double quote, a backslash or a control character, as `+++ "b/<name>"` with C escapes
 * and octal ones, even with `-z`. A name that holds a space is followed by a tab.
 */
const ADDED_TO = /^\+\+\+ (?:"b\/((?:[^"\\]|\\(?:[abtnvfr"\\]|[0-3][0-7]{2}))*)"|b\/(.+?))\t?\r?$/;

const ESCAPED: Record<string, number> = { a: 7, b: 8, t: 9, n: 10, v: 11, f: 12, r: 13, '"': 34, "\\": 92 };

/** Each escape stands for a byte and not for a character: `\303\251` is `é`, in UTF-8. */
function unquoted(quoted: string): string {
  const parts = quoted.split(/(\\[0-3][0-7]{2}|\\.)/).map((part, index) => {
    if (index % 2 === 0) return Buffer.from(part, "utf8");
    return Buffer.of(part.length === 4 ? Number.parseInt(part.slice(1), 8) : (ESCAPED[part.slice(1)] ?? 0));
  });
  return Buffer.concat(parts).toString("utf8");
}

/** The diff has to be made with `--unified=0`: a line of context would count as added. */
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
    else if (line.startsWith("+++ ")) {
      const [, quoted, plain] = ADDED_TO.exec(line) ?? [];
      file = quoted === undefined ? (plain ?? null) : unquoted(quoted);
    }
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
 * A relative name is read from the repository's root, where the tests are taken to run. No name is trimmed: it may
 * begin or end with a space, and would be filed under another file's.
 */
export function parseLcov(text: string, root: string): Coverage {
  const coverage: Coverage = new Map();
  let lines: Map<number, number> | null = null;
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith("SF:")) {
      const named = line.slice(3);
      const path = slashes(relative(root, isAbsolute(named) ? named : resolve(root, named)));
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
  countedByReport: number;
  run: number;
  missed: [string, number[]][];
  /** The files with added lines that the report does not name, though it names files of the same kind. */
  unknown: string[];
}

const kindOf = (path: string): string => /\.[^./]+$/.exec(path)?.[0] ?? "";

export function coverageOfChange(added: Lines, coverage: Coverage): ChangeCoverage {
  const known = new Set([...coverage.keys()].map(kindOf));
  const result: ChangeCoverage = { countedByReport: 0, run: 0, missed: [], unknown: [] };
  for (const [file, lines] of added) {
    const times = coverage.get(file);
    if (times === undefined) {
      if (known.has(kindOf(file))) result.unknown.push(file);
      continue;
    }
    const counted = [...lines].filter((line) => times.has(line)).toSorted((one, other) => one - other);
    const missed = counted.filter((line) => times.get(line) === 0);
    result.countedByReport += counted.length;
    result.run += counted.length - missed.length;
    if (missed.length > 0) result.missed.push([file, missed]);
  }
  return result;
}

/** A change with no line to count passes. */
export function coverageReaches({ countedByReport, run }: ChangeCoverage, minimum: number): boolean {
  return run * 100 >= minimum * countedByReport;
}

/** Rounded down, so that it never says more than is so. */
export function percentRun({ countedByReport, run }: ChangeCoverage): number {
  return countedByReport === 0 ? 100 : Math.floor((run * 100) / countedByReport);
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
