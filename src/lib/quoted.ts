// Outside text as one line of a person's terminal (standards/areas/input.md, output and limits): an error, a program's
// output or a model's answer, which may carry control characters, invisible ones or no end.
import { errorMessage } from "./errors.ts";
import { withoutInvisible } from "./invisible.ts";

// The longest line quoted, in UTF-16 units.
export const QUOTED = 200;

/**
 * Its first line cut at 200 UTF-16 units with "…", without control characters, and without invisible characters
 * (lib/invisible.ts), which it counts. Every line that shows outside text goes through it.
 */
export function quoted(error: unknown): string {
  const [line = ""] = errorMessage(error).split("\n", 1);
  // A cut between an emoji's two units leaves a lone surrogate (Cs), removed with the control characters (Cc).
  const shown = withoutInvisible(line.slice(0, QUOTED).replace(/[\p{Cc}\p{Cs}]/gu, ""));
  const removed = shown.removed === 0 ? "" : ` (invisible characters removed: ${shown.removed})`;
  return `${shown.text}${line.length > QUOTED ? "…" : ""}${removed}`;
}
