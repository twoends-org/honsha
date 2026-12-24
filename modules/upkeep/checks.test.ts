import assert from "node:assert/strict";
import { test } from "node:test";
import { readChecks } from "./checks.ts";

test("a check is an item of the list, with its day, who answers for it and what to look at, on as many lines as it has", () => {
  const text = [
    "# Checks put off",
    "",
    "Each waits for its day: 2026-01-01, nobody: this is no item.",
    "",
    "- 2027-01-15, the person: whether the alerts still come,",
    "  one a day: no more",
    "- 2026-12-01, the session of the review: the size of the log",
    "",
    "After the list.",
    "",
    "* 2027-02-01, the maintainer: the licence",
  ].join("\r\n");
  assert.deepEqual(readChecks(text), {
    checks: [
      { day: "2026-12-01", who: "the session of the review", what: "the size of the log" },
      { day: "2027-01-15", who: "the person", what: "whether the alerts still come, one a day: no more" },
      { day: "2027-02-01", who: "the maintainer", what: "the licence" },
    ],
    wrong: [],
  });
});

test("an item in another form is no check, and none is passed over", () => {
  const items = [
    "2027-02-30, the person: a day that does not exist",
    "2027-1-5, the person: a day in another form",
    "the person: no day",
    "2027-01-15: nobody answers",
    "2027-01-15, the person",
    "2027-01-15, the person:",
    "2027-01-15, : nobody answers",
  ];
  const { checks, wrong } = readChecks(items.map((item) => `- ${item}\n`).join(""));
  assert.deepEqual(checks, []);
  assert.deepEqual(wrong, items);
  assert.deepEqual(readChecks("1. 2027-01-15, the person: a number\n").checks.length, 1);
});

test("a check written as no item of a list is wrong, and is passed over nowhere", () => {
  const text =
    "# Checks\n\n-2027-01-15, a: no space\n\n| 2027-01-16 | b | a row |\n\n2027-01-17, c: no mark\n\n- 2027-01-18, d: one\n-2027-01-19, e: two\n";
  const { checks, wrong } = readChecks(text);
  assert.deepEqual(checks, [{ day: "2027-01-18", who: "d", what: "one" }]);
  assert.deepEqual(wrong, [
    "-2027-01-15, a: no space",
    "| 2027-01-16 | b | a row |",
    "2027-01-17, c: no mark",
    "-2027-01-19, e: two",
  ]);
  // The whole form with no mark, right under an item and not set in, is told from a line of that item.
  assert.deepEqual(readChecks("- 2027-01-15, a: one\n2027-01-10, b: two\n"), {
    checks: [{ day: "2027-01-15", who: "a", what: "one" }],
    wrong: ["2027-01-10, b: two"],
  });
  // A day that begins the second line of an item is its text, and a check inside an item is a check.
  assert.deepEqual(readChecks("- 2027-01-15, a: as on\n  2026-12-01, once\n  - 2027-01-16, b: two\n").checks, [
    { day: "2027-01-15", who: "a", what: "as on 2026-12-01, once" },
    { day: "2027-01-16", who: "b", what: "two" },
  ]);
});

test("a list that is set in is read item by item, and a list inside an item is a part of it", () => {
  const { checks } = readChecks("  - 2027-01-15, a: one\n    - a part\n  - 2027-01-16, b: two\n");
  assert.deepEqual(
    checks.map(({ what }) => what),
    ["one - a part", "two"],
  );
});

test("a file with no item holds no check, and no text of one moves the terminal or ends its line", () => {
  assert.deepEqual(readChecks("# Checks put off\n\nNone today.\n"), { checks: [], wrong: [] });
  assert.deepEqual(readChecks("- 2027-01-15, a\u001b[2J: b\u2028wrong    c\n").checks, [
    { day: "2027-01-15", who: "a [2J", what: "b wrong c" },
  ]);
});

test("a long line is read in no more time than another", () => {
  const start = performance.now();
  readChecks(`- 2027-01-15, ${"a ".repeat(100_000)}\n${" ".repeat(200_000)}x\n`);
  assert.ok(performance.now() - start < 2000);
});
