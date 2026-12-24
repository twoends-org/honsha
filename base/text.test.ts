import assert from "node:assert/strict";
import { test } from "node:test";
import { linesOf, oneLine } from "./text.ts";

test("a text is joined on one line, and no character of it ends the line or moves the terminal", () => {
  assert.equal(oneLine("  a hole\r\nOn this machine:\n\n  wrong    it all\t "), "a hole On this machine: wrong it all");
  assert.equal(oneLine("one\rtwo\u2028three\u2029four\u0085five\u001b[2Jsix\u0000"), "one two three four five [2Jsix");
  // Marks that nobody sees, and that turn the text around or hide a part of it, go too.
  assert.equal(oneLine("a\u202eb\u200bc\u{e0041}de\ufe0f\u{e0101}f\u3164\u034fg"), "abcdefg");
});

test("a list of texts is a line for each after its word, and one that says that there is none", () => {
  assert.deepEqual(linesOf("old", ["one\ntwo", "three"], "nothing"), ["old      one two", "old      three"]);
  assert.deepEqual(linesOf("old", [], "nothing is old"), ["ok       nothing is old"]);
});
