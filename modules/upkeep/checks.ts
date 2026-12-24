// The checks that a project's works put off, in `docs/checks.md`: each an item of a list with its day, who answers for
// it and what to look at. The work that puts one off writes it, and the one that settles it takes it out, so the file
// holds what is still to be looked at, and is not there where nothing is. `honsha doctor` names each on its day. This
// file works on text alone.

import { isDay } from "../../base/days.ts";
import { oneLine } from "../../base/text.ts";

/** Where a project keeps the checks that it put off, from its root. */
export const CHECKS_FILE = "docs/checks.md";

/** The one form of a check, as its author writes it. */
export const CHECK_FORM = "- <YYYY-MM-DD>, <who answers for it>: <what to look at>";

interface Check {
  /** The day from which it is due, as `2027-01-15`. */
  day: string;
  who: string;
  what: string;
}

/** The mark that opens an item, with the spaces before it: those of an item inside another are more. */
const MARK = /^(\s*)(?:[-*+]|\d{1,9}[.)])\s+(?=\S)/;
/** A day where one of a check stands: after a mark that opens no item, as a hyphen with no space or a table's bar. */
const STRAY = /^\s*[-*+|]\s*\d{4}-\d{2}-\d{2}/;
const OPENS_WITH_DAY = /^\d{4}-\d{2}-\d{2}/;
const CHECK = /^(\d{4}-\d{2}-\d{2}), ([^\s:][^:]*): (\S.*)$/;

/**
 * The items of the lists of a text, each on one line. A line that follows one with no empty line between is its own,
 * but for an item inside it that opens with a day, which is a check too, and for a line that is not set in and has the
 * whole form of a check. That one, and any that opens with a day and is no item, is given as a stray one, whole: a
 * check that nobody would be told of otherwise.
 */
function itemsOf(text: string): { text: string; stray: boolean }[] {
  const items: { lines: string[]; stray: boolean }[] = [];
  // The spaces before the mark of the item that the next line may belong to, or null where there is none.
  let open: number | null = null;
  for (const line of text.split(/\r?\n/)) {
    const mark = MARK.exec(line);
    const setIn = mark?.[1]?.length ?? 0;
    const said = line.slice(mark?.[0].length ?? 0);
    if (mark !== null && (open === null || setIn <= open || OPENS_WITH_DAY.test(said))) {
      items.push({ lines: [said], stray: false });
      open = setIn;
    } else if (STRAY.test(line) || (open === null && OPENS_WITH_DAY.test(line.trim())) || CHECK.test(line)) {
      items.push({ lines: [line], stray: true });
      open = 0;
    } else if (line.trim() === "") open = null;
    else if (open !== null) items.at(-1)?.lines.push(line);
  }
  return items.map(({ lines, stray }) => ({ text: oneLine(lines.join("\n")), stray }));
}

/** The checks of the file's text, the nearest day first, and the items that are none, as they are written. */
export function readChecks(text: string): { checks: Check[]; wrong: string[] } {
  const checks: Check[] = [];
  const wrong: string[] = [];
  for (const { text: item, stray } of itemsOf(text)) {
    const [, day = "", who = "", what = ""] = CHECK.exec(item) ?? [];
    if (!stray && day !== "" && isDay(day)) checks.push({ day, who, what });
    else wrong.push(item);
  }
  return { checks: checks.toSorted((one, other) => one.day.localeCompare(other.day)), wrong };
}
