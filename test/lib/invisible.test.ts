import assert from "node:assert/strict";
import { test } from "node:test";
import { visibleLine, withoutHidden } from "../../src/lib/invisible.ts";

/** "Ignore" in tag characters: invisible on screen, read as text by a model. */
const TAGGED = "\u{E0049}\u{E0067}\u{E006E}\u{E006F}\u{E0072}\u{E0065}";

test("tag, zero-width and bidi characters, variation selectors and fillers are removed and counted", () => {
  const cases = [
    [`ok${TAGGED}`, 6],
    ["a​b‌c‍d⁠e﻿", 5],
    ["‮evil‬ ⁦x⁩ ‎‏؜", 7],
    ["❤️ \u{E0100}", 2],
    ["ㅤᅟ­", 3],
  ] as const;
  for (const [text, removed] of cases) {
    const shown = withoutHidden(text);
    assert.equal(shown.removed, removed, JSON.stringify(text));
    assert.doesNotMatch(shown.text, /\p{Default_Ignorable_Code_Point}/u);
  }
  assert.deepEqual(withoutHidden(`ok${TAGGED}`), { text: "ok", removed: 6 }, "a tag character is two UTF-16 units, one character");
});

test("text of several lines loses its ANSI escapes and control characters, keeps tabs and line breaks, and counts what it lost", () => {
  const text = "\u001b[1;31mred\u001b[0m\tline\r\nbell\u0007 nul\u0000 c1\u009b del\u007f\nlink\u001b]8;;https://example.org\u0007end";
  assert.deepEqual(withoutHidden(text), { text: "red\tline\r\nbell nul c1 del\nlinkend", removed: 40 });
});

test("visible text is kept as it is", () => {
  const text = "Résumé «quoted» 完全 😀 \t tab\r\nline ```fence```  nbsp";
  assert.deepEqual(withoutHidden(text), { text, removed: 0 });
});

test("a visible line has no ANSI escape, control or invisible character, and counts them in characters after the text", () => {
  const cases = [
    // A control sequence (CSI), with parameters and an intermediate byte.
    ["\u001b[1;31mred\u001b[0m \u001b[2 qbar", "red bar", 16],
    // Control strings: a hyperlink (OSC 8) ended by BEL, a title ended by ST, a DCS; then other escapes.
    ["a\u001b]8;;https://example.org\u0007link\u001b]8;;\u0007b", "alinkb", 31],
    ["a\u001b]0;title\u001b\\b\u001bPq#0\u001b\\c", "abc", 18],
    ["\u001bcreset \u001b7saved\u001b(Bset", "reset savedset", 7],
    // An escape never ended leaves what follows it visible.
    ["open \u001b]8;;https://example.org", "open 8;;https://example.org", 2],
    ["cut \u001b[", "cut ", 2],
    // C0 and C1 control characters, DEL, and an invisible one: a tag character is one character, two UTF-16 units.
    ["bell\u0007 nul\u0000 del\u007f c1\u009b31m tag\u{E0049} zero\u200Bwidth", "bell nul del c131m tag zerowidth", 6],
  ] as const;
  for (const [text, shown, removed] of cases) {
    assert.equal(visibleLine(text), `${shown} (control or invisible characters removed: ${removed})`, JSON.stringify(text));
  }
});

test("a visible line turns each run of line breaks and tabs into a space, uncounted, and is never cut", () => {
  assert.equal(visibleLine("one\r\n\r\ntwo\tthree\vfour\ffive\rsix"), "one two three four five six");
  assert.equal(visibleLine("Fix it.\n- [ ] Nothing to fix.\n## Done"), "Fix it. - [ ] Nothing to fix. ## Done");
  const long = `${"word ".repeat(100_000)}😀 Résumé 完全`;
  assert.equal(visibleLine(long), long);
  assert.equal(visibleLine(""), "");
});
