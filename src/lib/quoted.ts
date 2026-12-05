// Outside text as one line of a person's terminal (standards/areas/input.md, output and limits): an error, a program's
// output or a model's answer, which may carry control characters, ANSI escapes, invisible ones or no end.
import { errorMessage } from "./errors.ts";
import { visibleLine } from "./invisible.ts";

// The longest line quoted, in UTF-16 units.
export const QUOTED = 200;

/**
 * Its first line cut at 200 UTF-16 units with "…", as a visible line (lib/invisible.ts): without ANSI escapes,
 * control characters and invisible ones, which it counts. Every line that shows outside text goes through it.
 */
export function quoted(error: unknown): string {
  const [line = ""] = errorMessage(error).split(/\r?\n/, 1);
  // A cut between an emoji's two units leaves a lone surrogate (Cs), which is dropped.
  return visibleLine(`${line.slice(0, QUOTED).replace(/\p{Cs}/gu, "")}${line.length > QUOTED ? "…" : ""}`);
}
