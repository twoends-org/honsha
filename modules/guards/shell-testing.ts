// How the tests ask the guard of git about a line.

import { commandsIn } from "../../base/shell-line.ts";
import { gitRefusal } from "./shell.ts";

/** What a session is told of a line that it is about to run on this branch, or null where the line goes on. */
export function shellRefusal(attempt: { line: string; branch: string; defaultBranch: string }): string | null {
  const commands = commandsIn(attempt.line);
  return typeof commands === "string" ? commands : gitRefusal({ ...attempt, commands });
}
