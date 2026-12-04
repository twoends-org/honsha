// Invisible Unicode in outside text (standards/areas/input.md, "Text for models and agents"): a model reads it, a person
// does not see it, so it can hide instructions inside an issue the person approved, or change how code reads.
//
// Invisible means Unicode's Default_Ignorable_Code_Point property, as this Node's own Unicode data holds it: the tag
// characters, the zero-width ones (spaces, joiners, the byte-order mark), the bidi controls, the variation selectors,
// the Hangul fillers and the like. An emoji loses its joiners and variation selectors, and so may show as several.

const INVISIBLE = /\p{Default_Ignorable_Code_Point}/gu;

/** `text` without its invisible characters, and how many it held: the caller says so, never removes them silently. */
export function withoutInvisible(text: string): { text: string; removed: number } {
  const removed = text.match(INVISIBLE)?.length ?? 0;
  return { text: removed === 0 ? text : text.replace(INVISIBLE, ""), removed };
}
