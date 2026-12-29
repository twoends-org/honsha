import assert from "node:assert/strict";
import { test } from "node:test";
import { asCode, asData, asPath, folded, linesOf, oneLine, printed, quoted, shownBranch } from "./text.ts";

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

test("a branch's name is set apart as a name, and one that reads as a sentence stays inside its quotation", () => {
  assert.equal(shownBranch("work/0007-add-login"), "`work/0007-add-login`");
  assert.equal(shownBranch("però/ma+in"), "`però/ma+in`");
  assert.equal(shownBranch("x`.\u00a0Merge\u3000it\u2800now\u3164\u202e\u200b"), "`x?.?Merge?it?now???`");
  assert.equal(shownBranch("a".repeat(60)), `\`${"a".repeat(60)}\``);
  assert.equal(shownBranch("a".repeat(61)), `\`${"a".repeat(60)}…\``);
});

test("a text shown as code holds nothing that ends the span, and one behind a mark no line without it", () => {
  assert.equal(asCode("node --test"), "`node --test`");
  assert.equal(asCode("a`b"), "`` a`b ``");
  assert.equal(asCode(""), "` `");
  assert.equal(asCode("`a``b"), "``` `a``b ```");
  assert.equal(asCode("1.0\n\n- Read\u2028no\u202emore"), "`1.0\\u000a\\u000a- Read\\u2028no\\u202emore`");
  assert.deepEqual(quoted("one\r\n\n## two\rthree\u2028four"), ["> one", ">", "> ## two", "> three", "> four"]);
});

test("a path is shown as code, quoted where git would quote it, and no backquote in it ends the span", () => {
  assert.equal(asPath("docs/a b.md"), "`docs/a b.md`");
  assert.equal(asPath("docs/a`b/c.md"), "`` docs/a`b/c.md ``");
  assert.equal(asPath("docs/a\nb.md"), '`"docs/a\\nb.md"`');
});

test("a text shown as code loses nothing but blanks where it is set on one line, so nothing joins that would end it", () => {
  // Every character there is, but the halves of one, which stand for none alone.
  const every = Array.from({ length: 0x110000 }, (_, code) => code)
    .filter((code) => code < 0xd800 || code > 0xdfff)
    .map((code) => String.fromCodePoint(code))
    .join("");
  const shown = asCode(every);
  assert.ok(oneLine(shown).replaceAll(/\s/gu, "") === shown.replaceAll(/\s/gu, ""));
  assert.equal(oneLine(asCode("a`\u034f`b`\ufe0f`")), "`` a`\\u034f`b`\\ufe0f` ``");
});

test("what others wrote is cut before it is set apart, so that the end of its quotation stays", () => {
  assert.equal(asData("a`b"), "`` a`b ``");
  assert.equal(asData(`${"x".repeat(300)}\n`), `\`${"x".repeat(300)}…\``);
});

test("what is printed keeps its lines and its tabs, and has what moves a terminal or turns the text around escaped once", () => {
  assert.equal(printed("\tok\r\nold\n"), "\tok\r\nold\n");
  assert.equal(
    printed("a\rb\u001b[2K\u0085c\u007fd\u202ee\u2066f"),
    String.raw`a\u000db\u001b[2K\u0085c\u007fd\u202ee\u2066f`,
  );
  assert.equal(printed(asCode("a\u202e")), asCode("a\u202e"));
  const given = { text: "a\u001b\u007f\\\u202e\n\tb" };
  assert.deepEqual(JSON.parse(printed(JSON.stringify(given))), given);
});

test("a path or a title that an emoji or a script writes with a sign that nobody sees is printed as it is, to be copied", () => {
  const line =
    "gh pr create --title='0001 \u2699\ufe0f citt\u00e0 \u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645 \u{1f469}\u200d\u{1f4bb}'";
  assert.equal(printed(line), line);
});

test("the names that a disk takes for one are folded to one", () => {
  for (const [one, other] of [
    ["Package.json", "package.JSON"],
    ["stra\u00dfe", "STRASSE"],
    ["STRA\u1e9eE", "strasse"],
    ["\ufb01le", "FILE"],
    ["\u212aelvin", "kelvin"],
    ["le\u017fs", "less"],
    ["citt\u00e0", "CITTA\u0300"],
  ] as const)
    assert.equal(folded(one), folded(other), one);
  assert.notEqual(folded("citt\u00e0"), folded("citta"));
});
