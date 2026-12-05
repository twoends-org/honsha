import assert from "node:assert/strict";
import { test } from "node:test";
import { quoted } from "../../src/lib/quoted.ts";

test("a quoted line is the first, cut at 200 UTF-16 units, without ANSI escapes, control or invisible characters, which it counts", () => {
  assert.equal(quoted(new Error("\u001b[31mfirst\u0007\r\nsecond")), "first (control or invisible characters removed: 6)");
  assert.equal(quoted(`${"x".repeat(200)}\nmore`), "x".repeat(200));
  assert.equal(quoted("x".repeat(201)), `${"x".repeat(200)}…`);
  assert.equal(quoted("y".repeat(10_000_000)), `${"y".repeat(200)}…`);
  // An emoji is two UTF-16 units: a cut between them drops its first half, as a lone surrogate.
  assert.equal(quoted("😀".repeat(100)), "😀".repeat(100));
  assert.equal(quoted(`x${"😀".repeat(100)}`), `x${"😀".repeat(99)}…`);
  assert.equal(quoted("a\uD800b"), "ab");
  assert.equal(quoted("a\u200Bb\u202Ec\u{E0041}"), "abc (control or invisible characters removed: 3)");
  assert.equal(quoted("a\rb\tc"), "a b c");
  assert.equal(quoted(""), "");
});
