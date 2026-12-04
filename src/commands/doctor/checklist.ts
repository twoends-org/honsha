// The ok / warn / fail checklist that `doctor` and `kit-check` print. Only a fail changes the exit code: a warn is
// something to fix soon, a note something the person checks by hand.
import { errorMessage, EXIT } from "../../lib/errors.ts";
import { withoutInvisible } from "../../lib/invisible.ts";

export type Status = "ok" | "warn" | "fail" | "note";

// The longest line a check quotes, in code points.
const QUOTED = 200;

export interface Check {
  status: Status;
  name: string;
  summary: string;
  details: string[];
}

export function check(status: Status, name: string, summary: string, details: string[] = []): Check {
  return { status, name, summary, details };
}

/** Runs a check; an unexpected error becomes its fail instead of stopping the whole list. */
export async function guarded(name: string, body: () => Check | Promise<Check>): Promise<Check> {
  try {
    return await body();
  } catch (error) {
    return check("fail", name, quoted(error));
  }
}

/**
 * An error, or a program's or a model's message, as a line of the checklist quotes it (standards/areas/input.md, output
 * and limits): its first line without control characters, cut at 200 code points with "…", and without invisible
 * characters (lib/invisible.ts), which it counts. It may quote gh's, git's or a session's output.
 */
export function quoted(error: unknown): string {
  // A code point is one or two UTF-16 units: the first 401 units tell whether a line holds more than 200.
  const chars = [...(errorMessage(error).slice(0, 2 * QUOTED + 1).split("\n")[0] ?? "")];
  const shown = withoutInvisible(chars.slice(0, QUOTED).join("").replace(/\p{Cc}/gu, ""));
  const removed = shown.removed === 0 ? "" : ` (invisible characters removed: ${shown.removed})`;
  return `${shown.text}${chars.length > QUOTED ? "…" : ""}${removed}`;
}

export function formatCheck(item: Check): string {
  const details = item.details.map((line) => `        ${line}\n`).join("");
  return `${item.status.padEnd(4)}  ${item.name}: ${item.summary}\n${details}`;
}

export function exitCode(checks: readonly Check[]): number {
  return checks.some((item) => item.status === "fail") ? EXIT.failed : EXIT.ok;
}
