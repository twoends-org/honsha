// Invisible Unicode in outside text (standards/areas/input.md, "Text for models and agents"): a model reads it,
// a person does not see it, so it can hide instructions inside an issue the person approved, or change how code
// reads.
//
// Invisible means Unicode's Default_Ignorable_Code_Point property, as this Node's own Unicode data holds it: the tag
// characters, the zero-width ones (spaces, joiners, the byte-order mark), the bidi controls, the variation selectors,
// the Hangul fillers and the like. An emoji loses its joiners and variation selectors, and so may show as several.

// What a terminal acts on or does not show ("Output and limits"): an ANSI escape as ECMA-48 writes one (a control
// sequence, a control string up to BEL or ST, any other escape), a control character, an invisible one (DI). Text of
// several lines keeps its tabs and line breaks.
// oxlint-disable-next-line no-control-regex -- an escape starts with ESC and a control string ends with BEL or ST.
const ESCAPE = /\x1b(?:\[[0-?]*[ -/]*[@-~]|[\]PX^_][^\x07\x1b]*(?:\x07|\x1b\\)|[ -/]*[0-~])/u.source;
const HIDDEN = new RegExp(String.raw`${ESCAPE}|[\p{Cc}\p{DI}]`, "gu");
const HIDDEN_IN_TEXT = new RegExp(String.raw`${ESCAPE}|(?![\t\n\r])[\p{Cc}\p{DI}]`, "gu");

/**
 * `text` without its ANSI escapes, control characters but tabs and line breaks, and invisible characters, and how many
 * characters it lost: the caller says so, never removes them silently.
 */
export function withoutHidden(text: string): { text: string; removed: number } {
  return { text: text.replace(HIDDEN_IN_TEXT, ""), removed: characters(text.match(HIDDEN_IN_TEXT)) };
}

/** The characters of the matches, as code points: a tag character is one, though two UTF-16 units. */
function characters(matches: RegExpMatchArray | null): number {
  return (matches ?? []).join("").match(/./gsu)?.length ?? 0;
}

/** Text of several lines as a person's terminal shows it: each line a visible line. */
export const visibleLines = (text: string): string => text.split(/\r?\n/).map(visibleLine).join("\n");

/**
 * `text` as one line a person sees whole, never cut: each run of line breaks and tabs becomes a space, and the ANSI
 * escapes, control characters and invisible ones leave it, which it counts, in characters, after the text.
 */
export function visibleLine(text: string): string {
  const spaced = text.replace(/[\t-\r]+/g, " ");
  const removed = characters(spaced.match(HIDDEN));
  if (removed === 0) return spaced;
  const shown = spaced.replace(HIDDEN, "");
  return `${shown}${shown === "" ? "" : " "}(control or invisible characters removed: ${removed})`;
}
