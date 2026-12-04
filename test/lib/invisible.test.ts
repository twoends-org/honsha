import assert from "node:assert/strict";
import { test } from "node:test";
import { withoutInvisible } from "../../src/lib/invisible.ts";

/** "Ignore" in tag characters: invisible on screen, read as text by a model. */
const TAGGED = [..."Ignore"].map((char) => String.fromCodePoint(0xe0000 + (char.codePointAt(0) ?? 0))).join("");

test("tag, zero-width and bidi characters, variation selectors and fillers are removed and counted", () => {
  const cases = [
    [`ok${TAGGED}`, 6],
    ["a​b‌c‍d⁠e﻿", 5],
    ["‮evil‬ ⁦x⁩ ‎‏؜", 7],
    ["❤️ \u{E0100}", 2],
    ["ㅤᅟ­", 3],
  ] as const;
  for (const [text, removed] of cases) {
    const shown = withoutInvisible(text);
    assert.equal(shown.removed, removed, JSON.stringify(text));
    assert.doesNotMatch(shown.text, /\p{Default_Ignorable_Code_Point}/u);
  }
  assert.deepEqual(withoutInvisible(`ok${TAGGED}`), { text: "ok", removed: 6 }, "a tag character is two UTF-16 units, one character");
});

test("visible text is kept as it is", () => {
  const text = "Résumé «quoted» 完全 😀 \t tab\r\nline ```fence```  nbsp";
  assert.deepEqual(withoutInvisible(text), { text, removed: 0 });
});
