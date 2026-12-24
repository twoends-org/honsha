// What an agent wrote, laid out before the plugin commits it: an assessor's report, and what a reviewer left open in a
// work's file. The project's format check reads both, and the plugin depends on no formatter of its own. Everything
// here works on text alone.

/** A mark that opens a list at the start of a line, as CommonMark reads it; its kind is the bullet, or `.` or `)`. */
const LIST_MARK = /^(?:([-*+])|\d{1,9}([.)]))(?:[ \t]|$)/;
const HEADING = /^#{1,6}(?:[ \t]|$)/;
/** A line that opens a fenced block, and its mark: one of backticks is followed by none, or it opens code in a line. */
const FENCE = /^[ \t]*(`{3,}(?=[^`]*$)|~{3,})/;

/** Whether a line closes the fenced block that a mark opened: the mark's character alone, as many times or more. */
function closesFence(line: string, mark: string): boolean {
  const bare = line.trim();
  return bare.length >= mark.length && [...bare].every((each) => each === mark[0]);
}

/**
 * An agent's text laid out as Markdown formatters agree to, for the blocks that the agents' forms are made of:
 * paragraphs, lists, headings and fenced blocks. A blank line comes before a list that follows text or a list of
 * another mark, before text that follows a list, and around a heading and a fenced block at the start of a line; no
 * two come together, no line ends with a space, and every line ends with a line feed alone. Only blank lines and the
 * ends of lines change: every word stays on its line. What formatters disagree on, such as the mark of emphasis, stays
 * as the agent wrote it, and so do the blocks that the forms have not, such as a quote, which a format check may still
 * find wanting.
 */
export function laidOut(text: string): string {
  const lines: string[] = [];
  /** Whether a blank line comes before the next line that is not blank. */
  let gap = false;
  /** The kind of the mark of the list that the lines above are in, or null where they are in none. */
  let list: string | null = null;
  /** The fenced block that the lines above are in, by the mark that closes it, and whether it is at a line's start. */
  let fence: { mark: string; outer: boolean } | null = null;
  const put = (line: string): void => {
    if (gap && lines.length > 0) lines.push("");
    gap = false;
    lines.push(line);
  };
  // A carriage return alone ends a line as a Markdown reader takes it: kept inside one, it would let text leave a quote.
  for (const line of text.split(/\r\n|\r|\n/).map((each) => each.trimEnd())) {
    if (fence !== null) {
      lines.push(line);
      if (closesFence(line, fence.mark)) {
        gap = fence.outer;
        fence = null;
      }
      continue;
    }
    if (line === "") {
      gap = true;
      continue;
    }
    const indented = line.startsWith(" ") || line.startsWith("\t");
    const mark = FENCE.exec(line)?.[1];
    if (mark !== undefined) {
      if (!indented) {
        gap = true;
        list = null;
      }
      put(line);
      fence = { mark, outer: !indented };
      continue;
    }
    // An indented line goes on with the item above it, or with its paragraph.
    if (indented) {
      put(line);
      continue;
    }
    if (HEADING.test(line)) {
      gap = true;
      put(line);
      gap = true;
      list = null;
      continue;
    }
    // A line at the start begins a block of its own where it is not of the list above: an item after text or after a
    // list of another mark, text after a list. Otherwise a formatter takes it into the block above.
    const opens = LIST_MARK.exec(line);
    const kind = opens === null ? null : (opens[1] ?? opens[2] ?? null);
    if (kind !== list) gap = true;
    list = kind;
    put(line);
  }
  return lines.join("\n");
}
