// What a command takes from whoever runs it, beside its words.

import { readFileSync } from "node:fs";
import { isatty } from "node:tty";

/** What was piped to the command, which has to be something. */
export function piped(what: string): string {
  // Asked of the descriptor: `process.stdin` would open it, and a pipe so opened may refuse a read that has to wait.
  const text = isatty(0) ? "" : readFileSync(0, "utf8");
  if (text.trim() === "") throw new Error(`${what} is expected on stdin, and nothing was piped in`);
  return text;
}
