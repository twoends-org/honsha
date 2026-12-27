// The checks that a project put off, in `docs/checks.md`, each with its day, who answers for it and what to look at.
// The work that settles one takes it out, so the file is not there where nothing waits.

import { isDay } from "../../base/days.ts";
import { oneLine } from "../../base/text.ts";

export const CHECKS_FILE = "docs/checks.md";

export const CHECK_FORM = "- <YYYY-MM-DD>, <who answers for it>: <what to look at>";

interface Check {
  /** The day from which it is due, as `2027-01-15`. */
  day: string;
  who: string;
  what: string;
}

/** The spaces before the mark tell an item that is inside another. */
const MARK = /^(\s*)(?:[-*+]|\d{1,9}[.)])\s+(?=\S)/;
/** A day after a mark that opens no item, as a hyphen with no space or a table's bar. */
const STRAY = /^\s*[-*+|]\s*\d{4}-\d{2}-\d{2}/;
const OPENS_WITH_DAY = /^\d{4}-\d{2}-\d{2}/;
const CHECK = /^(\d{4}-\d{2}-\d{2}), ([^\s:][^:]*): (\S.*)$/;

/**
 * A line right after an item is a part of it, but for a stray one, and so is an item set in deeper that does not open
 * with a day. Stray is what could pass for a check and is no item, since nobody would be told of it otherwise: a day
 * after a mark that opens no item, a line that opens with a day where no item is open, and one that is not set in and
 * has the whole form of a check.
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

/** `checks` has the nearest day first; `wrong` holds the items that are none, as they are written. */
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
