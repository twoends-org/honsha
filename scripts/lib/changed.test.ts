import assert from "node:assert/strict";
import { join, resolve } from "node:path";
import { test } from "node:test";
import {
  addedLines,
  asRanges,
  coverageOfChange,
  coverageReaches,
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

test("a file that the change removes and one that is no text add no line", () => {
  const diff = [
    "diff --git a/gone.ts b/gone.ts",
    "--- a/gone.ts",
    "+++ /dev/null",
    "@@ -1,2 +0,0 @@",
    "-one",
    "-two",
    "diff --git a/logo.png b/logo.png",
    "Binary files a/logo.png and b/logo.png differ",
    'diff --git "a/odd\\177.png" "b/odd\\177.png"',
    'Binary files "a/odd\\177.png" and "b/odd\\177.png" differ',
  ].join("\n");
  assert.deepEqual(asLists(addedLines(diff)), {});
});

test("a file whose name git quotes is read by the name that git holds, each escape undone", () => {
  // What git writes after `+++ ` for each name: quoted, with C escapes and octal ones for the bytes of the name.
  const headers: [string, string][] = [
    ['"b/a\\"b.ts"', 'a"b.ts'],
    ['"b/back\\\\slash.ts"', "back\\slash.ts"],
    ['"b/tab\\there.ts"', "tab\there.ts"],
    ['"b/line\\nfeed.ts"', "line\nfeed.ts"],
    ['"b/c\\a\\b\\v\\f\\r.ts"', "c\u0007\b\v\f\r.ts"],
    ['"b/odd\\177.ts"', "odd\u007f.ts"],
    ['"b/one\\001.ts"', "one\u0001.ts"],
    ['"b/caf\\303\\251.ts"', "café.ts"],
    ['"b/with space\\".ts"\t', 'with space".ts'],
  ];
  const diff = headers.flatMap(([header], index) => [
    `diff --git "a/${index}" "b/${index}"`,
    "--- /dev/null",
    `+++ ${header}`,
    "@@ -0,0 +1 @@",
    `+line ${index}`,
  ]);
  assert.deepEqual(asLists(addedLines(diff.join("\n"))), Object.fromEntries(headers.map(([, name]) => [name, [1]])));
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

test("a report names a file as it is written after SF:, a space at its start or end included, whatever its line ends", () => {
  const report = ["SF: lead.ts", "DA:1,1", "end_of_record", "SF:src/trail.ts ", "DA:2,0", "end_of_record", ""];
  for (const end of ["\n", "\r\n"]) {
    const coverage = parseLcov(report.join(end), root);
    assert.deepEqual([...coverage.keys()], [" lead.ts", "src/trail.ts "]);
    assert.deepEqual([...(coverage.get(" lead.ts") ?? [])], [[1, 1]]);
    assert.deepEqual([...(coverage.get("src/trail.ts ") ?? [])], [[2, 0]]);
  }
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
