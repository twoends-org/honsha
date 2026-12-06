// What a change is measured by on the lines that it adds, on text alone: which lines those are, how many of them the
// tests run, by a coverage report in LCOV, and which of them are code that is written elsewhere too. Nothing here
// knows a language: a report in LCOV comes from the tools of most, and a duplicate is lines that are the same.

import { createHash } from "node:crypto";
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

/**
 * How many lines in a row, the same in two places, are a duplicate. Two kinds of line are not counted and do not
 * interrupt the row: one with no letter and no digit, such as a closing brace, and one that brings in what another
 * file holds, since files that use the same things begin alike.
 */
export const DUPLICATE_LINES = 6;

const BRINGS_IN = /^(import|from|export \* from|using|use|#include|require)\b/;

export interface Duplicate {
  file: string;
  from: number;
  to: number;
  /** Where the same lines are written too. */
  twin: string;
  twinFrom: number;
  twinTo: number;
}

interface Written {
  number: number;
  text: string;
}

/** The lines of a text that say something, each without the spaces around it and with one space for each run of them. */
function writtenLines(text: string): Written[] {
  return text
    .split(/\r?\n/)
    .map((line, index) => ({ number: index + 1, text: line.trim().replace(/\s+/g, " ") }))
    .filter((line) => /[\p{L}\p{N}]/u.test(line.text) && !BRINGS_IN.test(line.text));
}

/** The mark of the row that starts at a line, or null for one line said over and over, as in a list of equal values. */
function markOf(lines: Written[], at: number): string | null {
  const row = lines.slice(at, at + DUPLICATE_LINES).map((line) => line.text);
  if (row.every((text) => text === row[0])) return null;
  return createHash("sha1").update(row.join("\n")).digest("base64");
}

/** Whether two ranges of lines, each from its first to its last, share a line. */
const overlaps = (one: [number, number], other: [number, number]): boolean => one[0] <= other[1] && other[0] <= one[1];

/**
 * The duplicates among `files`, by path and text: rows of lines that are the same in two places, with only white
 * space apart. With `touched`, only those with a line among them are given, so that a change answers for the
 * duplicates that it makes and not for those that it found.
 */
export function findDuplicates(files: Map<string, string>, touched: Lines | null = null): Duplicate[] {
  const written = new Map([...files].map(([file, text]) => [file, writtenLines(text)]));
  const places = new Map<string, { file: string; at: number }[]>();
  const marks = new Map<string, (string | null)[]>();
  for (const [file, lines] of written) {
    const own: (string | null)[] = [];
    for (let at = 0; at + DUPLICATE_LINES <= lines.length; at += 1) {
      const mark = markOf(lines, at);
      own.push(mark);
      if (mark !== null) places.set(mark, [...(places.get(mark) ?? []), { file, at }]);
    }
    marks.set(file, own);
  }

  const found: Duplicate[] = [];
  for (const [file, lines] of written) {
    const wanted = touched === null ? null : touched.get(file);
    if (touched !== null && wanted === undefined) continue;
    // The rows that are the same as rows of one other place, by how far apart the two are: rows that follow one
    // another at the same distance are one duplicate.
    const apart = new Map<string, { twin: string; shift: number; rows: number[] }>();
    for (const [at, mark] of (marks.get(file) ?? []).entries()) {
      if (mark === null) continue;
      if (wanted != null && !lines.slice(at, at + DUPLICATE_LINES).some((line) => wanted.has(line.number))) continue;
      for (const place of places.get(mark) ?? []) {
        // A row is no duplicate of itself, nor of one that shares lines with it.
        if (place.file === file && Math.abs(place.at - at) < DUPLICATE_LINES) continue;
        const key = `${place.file}\n${place.at - at}`;
        const group = apart.get(key) ?? { twin: place.file, shift: place.at - at, rows: [] };
        group.rows.push(at);
        apart.set(key, group);
      }
    }
    for (const { twin, shift, rows } of apart.values()) {
      const theirs = written.get(twin) ?? [];
      let first = rows[0] ?? 0;
      for (const [index, row] of rows.entries()) {
        if (rows[index + 1] === row + 1) continue;
        const last = row + DUPLICATE_LINES - 1;
        const duplicate: Duplicate = {
          file,
          from: lines[first]?.number ?? 0,
          to: lines[last]?.number ?? 0,
          twin,
          twinFrom: theirs[first + shift]?.number ?? 0,
          twinTo: theirs[last + shift]?.number ?? 0,
        };
        first = rows[index + 1] ?? 0;
        // The same two places are found from each of them where both are read.
        const seen = found.some(
          (each) =>
            each.file === twin &&
            each.twin === file &&
            overlaps([each.from, each.to], [duplicate.twinFrom, duplicate.twinTo]) &&
            overlaps([each.twinFrom, each.twinTo], [duplicate.from, duplicate.to]),
        );
        if (!seen) found.push(duplicate);
      }
    }
  }
  return found;
}

export function duplicateLine({ file, from, to, twin, twinFrom, twinTo }: Duplicate): string {
  return `${file} ${from}-${to} is also ${twin === file ? "its own" : twin} ${twinFrom}-${twinTo}`;
}
