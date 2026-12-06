import assert from "node:assert/strict";
import { join, resolve } from "node:path";
import { test } from "node:test";
import {
  addedLines,
  asRanges,
  coverageOfChange,
  coverageReaches,
  duplicateLine,
  findDuplicates,
  parseLcov,
  percentRun,
  type Lines,
} from "./changed.ts";

const lines = (entries: Record<string, number[]>): Lines =>
  new Map(Object.entries(entries).map(([file, numbers]) => [file, new Set(numbers)]));

const asLists = (found: Lines): Record<string, number[]> =>
  Object.fromEntries([...found].map(([file, numbers]) => [file, [...numbers]]));

test("the lines that a change adds are read from a diff with no context, file by file", () => {
  const diff = [
    "diff --git a/src/a.ts b/src/a.ts",
    "index 1111111..2222222 100644",
    "--- a/src/a.ts",
    "+++ b/src/a.ts",
    "@@ -3 +3,2 @@ function a() {",
    "-old",
    "+new",
    "+newer",
    "@@ -9,2 +10,0 @@",
    "-gone",
    "-gone too",
    "@@ -20,0 +19 @@",
    "+one more",
    "diff --git a/src/new file.ts b/src/new file.ts",
    "new file mode 100644",
    "--- /dev/null",
    "+++ b/src/new file.ts\t",
    "@@ -0,0 +1,3 @@",
    "+one",
    "+two",
    "+three",
    "\\ No newline at end of file",
  ].join("\n");
  assert.deepEqual(asLists(addedLines(diff)), { "src/a.ts": [3, 4, 19], "src/new file.ts": [1, 2, 3] });
});

test("a line of content that looks like a header of the diff is content", () => {
  const diff = [
    "diff --git a/notes.md b/notes.md",
    "--- a/notes.md",
    "+++ b/notes.md",
    "@@ -1,2 +1,3 @@",
    "--- a/other.md",
    "-@@ -5 +5,9 @@",
    "+++ b/other.md",
    "+@@ -7 +7,4 @@",
    "+diff --git a/x b/x",
    "@@ -8,0 +10 @@",
    "+last",
  ].join("\n");
  assert.deepEqual(asLists(addedLines(diff)), { "notes.md": [1, 2, 3, 10] });
});

test("a file that the change removes, one that is no text and one whose name git quotes add no line", () => {
  const diff = [
    "diff --git a/gone.ts b/gone.ts",
    "--- a/gone.ts",
    "+++ /dev/null",
    "@@ -1,2 +0,0 @@",
    "-one",
    "-two",
    "diff --git a/logo.png b/logo.png",
    "Binary files a/logo.png and b/logo.png differ",
    'diff --git "a/a\\"b.ts" "b/a\\"b.ts"',
    '--- "a/a\\"b.ts"',
    '+++ "b/a\\"b.ts"',
    "@@ -1 +1 @@",
    "-one",
    "+two",
  ].join("\n");
  assert.deepEqual(asLists(addedLines(diff)), {});
});

const root = resolve("repository");

test("a coverage report in LCOV names its files from the root or in full, and each line with how often it ran", () => {
  const report = [
    "TN:",
    "SF:src\\a.ts",
    "FNF:1",
    "DA:1,3",
    "DA:2,0",
    "DA:4,1,checksum",
    "LF:3",
    "end_of_record",
    `SF:${join(root, "src", "b.ts")}`,
    "DA:1,0",
    "end_of_record",
  ].join("\r\n");
  const coverage = parseLcov(report, root);
  assert.deepEqual([...coverage.keys()], ["src/a.ts", "src/b.ts"]);
  assert.deepEqual(
    [...(coverage.get("src/a.ts") ?? [])],
    [
      [1, 3],
      [2, 0],
      [4, 1],
    ],
  );
});

const record = (times: number): string => `SF:src/a.ts\nDA:1,${times}\nDA:2,0\nend_of_record\n`;

test("a report that names a file twice counts every run of a line", () => {
  const coverage = parseLcov(record(0) + record(2), root);
  assert.deepEqual(
    [...(coverage.get("src/a.ts") ?? [])],
    [
      [1, 2],
      [2, 0],
    ],
  );
});

test("the coverage of a change counts its added lines that the report counts, and names those that no test ran", () => {
  const coverage = parseLcov("SF:src/a.ts\nDA:1,1\nDA:2,0\nDA:3,0\nDA:5,2\nDA:9,0\nend_of_record\n", root);
  const added = lines({ "src/a.ts": [3, 2, 4, 5], "src/new.ts": [1, 2], "README.md": [1], "src/a.test.ts": [7] });
  const found = coverageOfChange(added, coverage);
  // Line 4 is one that cannot run, and line 9 is not the change's.
  assert.equal(found.counted, 3);
  assert.equal(found.run, 1);
  assert.deepEqual(found.missed, [["src/a.ts", [2, 3]]]);
  // A file of a kind that the report knows is missing from it; of another kind, it is no code to the report.
  assert.deepEqual(found.unknown, ["src/new.ts", "src/a.test.ts"]);
});

const of = (run: number, counted: number) => ({ run, counted, missed: [], unknown: [] });

test("the minimum is reached by the lines themselves, and the share that is shown never says more than is so", () => {
  assert.ok(coverageReaches(of(9, 10), 90));
  assert.ok(!coverageReaches(of(899, 1000), 90));
  assert.equal(percentRun(of(899, 1000)), 89);
  assert.equal(percentRun(of(10, 10)), 100);
  // A change that adds no line that can run has nothing to cover.
  assert.ok(coverageReaches(of(0, 0), 90));
  assert.equal(percentRun(of(0, 0)), 100);
});

test("line numbers are shown as ranges", () => {
  assert.equal(asRanges([3, 4, 5, 9, 11, 12]), "3-5, 9, 11-12");
  assert.equal(asRanges([]), "");
});

const row = (count: number, name = "step"): string[] =>
  Array.from({ length: count }, (_, index) => `${name}${index + 1}();`);

const said = (files: Record<string, string[]>, touched: Lines | null = null): string[] =>
  findDuplicates(new Map(Object.entries(files).map(([file, text]) => [file, text.join("\n")])), touched).map(
    duplicateLine,
  );

test("six lines in a row that are written in two places are one duplicate, and five are none", () => {
  assert.deepEqual(said({ "a.ts": ["first();", ...row(6)], "b.ts": row(6) }), ["a.ts 2-7 is also b.ts 1-6"]);
  assert.deepEqual(said({ "a.ts": row(5), "b.ts": row(5) }), []);
});

test("a longer row is one duplicate, with the lines of both places", () => {
  const found = said({ "a.ts": ["only();", "here();", ...row(9), "end();"], "b.ts": [...row(9), "other();"] });
  assert.deepEqual(found, ["a.ts 3-11 is also b.ts 1-9"]);
});

test("white space, lines with no word in them and lines that bring in another file do not tell two places apart", () => {
  const one = ['import { a } from "./a.ts";', "if (ready) {", ...row(4), "}", "done();"];
  const other = [
    'import { b } from "./b.ts";',
    "",
    "  if  (ready)   {",
    ...row(4).map((line) => `\t${line}`),
    "done();",
  ];
  assert.deepEqual(said({ "a.ts": one, "b.ts": other }), ["a.ts 2-8 is also b.ts 3-8"]);
  // Rows of such lines alone are no duplicate.
  const brought = Array.from({ length: 8 }, (_, index) => `import { x${index} } from "./x${index}.ts";`);
  assert.deepEqual(said({ "a.ts": brought, "b.ts": brought }), []);
});

test("a duplicate inside one file is found, and one line said over and over is none", () => {
  assert.deepEqual(said({ "a.ts": [...row(6), "between();", ...row(6)] }), ["a.ts 1-6 is also its own 8-13"]);
  assert.deepEqual(said({ "a.ts": Array.from({ length: 12 }, () => "null,") }), []);
});

test("with the lines of a change, only the duplicates that hold one of them are given", () => {
  const files = {
    "old.ts": [...row(6), ...row(6, "other")],
    "twin.ts": row(6),
    "new.ts": ["fresh();", ...row(6, "other")],
  };
  // The first two were alike before the change, which answers for its own lines alone.
  assert.deepEqual(said(files, lines({ "new.ts": [1, 2, 3, 4, 5, 6, 7] })), ["new.ts 2-7 is also old.ts 7-12"]);
  assert.deepEqual(said(files, lines({ "new.ts": [1] })), []);
  assert.deepEqual(said(files, lines({ "README.md": [1] })), []);
  assert.equal(said(files).length, 2);
});
