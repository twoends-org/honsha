// Lays out what an agent wrote before the plugin commits it: the project's format check reads it, and the plugin
// depends on no formatter.

/** A list's mark as CommonMark reads it; its kind is the bullet, or the `.` or `)` after a number. */
const LIST_MARK = /^(?:([-*+])|\d{1,9}([.)]))(?:[ \t]|$)/;
const HEADING = /^#{1,6}(?:[ \t]|$)/;
/** Backticks with another one after them on the line are code in a line, and open no block. */
const FENCE = /^[ \t]*(`{3,}(?=[^`]*$)|~{3,})/;

function closesFence(line: string, mark: string): boolean {
  const bare = line.trim();
  return bare.length >= mark.length && [...bare].every((each) => each === mark[0]);
}

/**
 * What each line is to the fenced blocks, or null where it is in none. Whatever cuts a text into sections asks this,
 * since a block may quote a heading.
 */
export function fencesIn(lines: string[]): ("opens" | "inside" | "closes" | null)[] {
  let mark: string | null = null;
  return lines.map((line) => {
    if (mark === null) {
      mark = FENCE.exec(line)?.[1] ?? null;
      return mark === null ? null : "opens";
    }
    if (!closesFence(line, mark)) return "inside";
    mark = null;
    return "closes";
  });
}

export interface Section {
  /** In small letters, and empty for what comes before the first heading. */
  heading: string;
  /** With the heading's own line. */
  lines: string[];
}

/** Cuts a text at its `##` headings, each at the start of its line. One inside a fenced block is none, but where `inBlocks`. */
export function sectionsOf(text: string, inBlocks = false): Section[] {
  const lines = text.split(/\r\n|\r|\n/);
  const fences = inBlocks ? [] : fencesIn(lines);
  const sections: Section[] = [{ heading: "", lines: [] }];
  for (const [at, line] of lines.entries()) {
    if (line.startsWith("## ") && (fences[at] ?? null) === null)
      sections.push({ heading: line.slice("## ".length).trim().toLowerCase(), lines: [] });
    sections.at(-1)?.lines.push(line);
  }
  return sections;
}

export const replaceEverySection = (text: string, heading: string, words: string): string =>
  sectionsOf(text)
    .flatMap((section) =>
      section.heading === heading.toLowerCase() ? [`## ${heading}`, "", words, ""] : section.lines,
    )
    .join("\n")
    .trim();

/**
 * Changes only blank lines and the ends of lines, as Markdown formatters agree on them for paragraphs, lists, headings
 * and fenced blocks. What they disagree on, such as the mark of emphasis, and any other block, such as a quote, stays
 * as written, and a format check may still find it wanting.
 */
export function laidOut(text: string): string {
  const lines: string[] = [];
  let isBlankNext = false;
  /** The kind of the mark of the list above, or null where there is none. */
  let list: string | null = null;
  let isFenceAtLineStart = false;
  const put = (line: string): void => {
    if (isBlankNext && lines.length > 0) lines.push("");
    isBlankNext = false;
    lines.push(line);
  };
  // A carriage return alone ends a line as a Markdown reader takes it: kept inside one, it would let text leave a quote.
  const all = text.split(/\r\n|\r|\n/).map((each) => each.trimEnd());
  const fences = fencesIn(all);
  for (const [at, line] of all.entries()) {
    const fence = fences[at];
    if (fence === "inside" || fence === "closes") {
      lines.push(line);
      if (fence === "closes") isBlankNext = isFenceAtLineStart;
      continue;
    }
    if (line === "") {
      isBlankNext = true;
      continue;
    }
    const indented = line.startsWith(" ") || line.startsWith("\t");
    if (fence === "opens") {
      isFenceAtLineStart = !indented;
      if (isFenceAtLineStart) {
        isBlankNext = true;
        list = null;
      }
      put(line);
      continue;
    }
    // An indented line goes on with the item above it, or with its paragraph.
    if (indented) {
      put(line);
      continue;
    }
    if (HEADING.test(line)) {
      isBlankNext = true;
      put(line);
      isBlankNext = true;
      list = null;
      continue;
    }
    // An item after text or after a list of another mark, and text after a list, begin a block of their own: with no
    // blank line a formatter takes them into the block above.
    const opens = LIST_MARK.exec(line);
    const kind = opens === null ? null : (opens[1] ?? opens[2] ?? null);
    if (kind !== list) isBlankNext = true;
    list = kind;
    put(line);
  }
  return lines.join("\n");
}
