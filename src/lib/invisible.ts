// Invisible Unicode in outside text (standards/areas/input.md, "Text for models and agents"): a model reads it,
// a person does not see it, so it can hide instructions inside an issue the person approved, or change how code
// reads.
//
// Invisible means Unicode's Default_Ignorable_Code_Point property, as this Node's own Unicode data holds it: the tag
// characters, the zero-width ones (spaces, joiners, the byte-order mark), the bidi controls, the variation selectors,
// the Hangul fillers and the like. An emoji loses its joiners and variation selectors, and so may show as several.

const INVISIBLE = /\p{Default_Ignorable_Code_Point}/gu;
// What a terminal acts on or does not show ("Output and limits"): an ANSI escape as ECMA-48 writes one (a control
// sequence, a control string up to BEL or ST, any other escape), a control character, an invisible one (DI).
const HIDDEN = /\x1b(?:\[[0-?]*[ -/]*[@-~]|[\]PX^_][^\x07\x1b]*(?:\x07|\x1b\\)|[ -/]*[0-~])|[\p{Cc}\p{DI}]/gu;

/** `text` without its invisible characters, and how many it held: the caller says so, never removes them silently. */
export function withoutInvisible(text: string): { text: string; removed: number } {
  return { text: text.replace(INVISIBLE, ""), removed: text.match(INVISIBLE)?.length ?? 0 };
}

/**
 * `text` as one line a person sees whole, never cut: each run of line breaks and tabs becomes a space, and the ANSI
 * escapes, control characters and invisible ones leave it, which it counts, in characters, after the text.
 */
export function visibleLine(text: string): string {
  const spaced = text.replace(/[\t-\r]+/g, " ");
  const removed = [...(spaced.match(HIDDEN) ?? []).join("")].length;
  if (removed === 0) return spaced;
  const shown = spaced.replace(HIDDEN, "");
  return `${shown}${shown === "" ? "" : " "}(control or invisible characters removed: ${removed})`;
}
