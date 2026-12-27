// An answer of one of the plugin's agents, from its end until the command that records it.

import { existsSync, writeFileSync } from "node:fs";

/**
 * Gives what to tell the agent where its answer is not kept, and null where it is, or where one was kept already: the
 * first stands, so that an agent started again cannot replace it. `commitOf` throws on an answer out of form.
 */
export function keepFirst(
  file: string,
  answer: string,
  head: string,
  owed: "report" | "assessment",
  commitOf: (answer: string) => string,
): string | null {
  if (existsSync(file)) return null;
  try {
    const commit = commitOf(answer);
    if (!head.startsWith(commit))
      return `Your ${owed} names commit ${commit}, and the pack names ${head.slice(0, 7)}. Answer again, in the form that your instructions give.`;
  } catch (error) {
    return `${error instanceof Error ? error.message : String(error)}. Answer again, in the form that your instructions give, with nothing before its first line.`;
  }
  writeFileSync(file, answer);
  return null;
}
