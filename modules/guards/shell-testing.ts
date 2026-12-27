// How the tests ask the guard of git about a line.

import { commandsIn } from "../../base/shell-line.ts";
import { gitRefusal } from "./shell.ts";

export function shellRefusal(attempt: { line: string; branch: string; defaultBranch: string }): string | null {
  const commands = commandsIn(attempt.line);
  return typeof commands === "string" ? commands : gitRefusal({ ...attempt, commands });
}
