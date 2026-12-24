// An answer of one of the plugin's agents, from its end until the command that records it.

import { existsSync, writeFileSync } from "node:fs";

/**
 * Keeps an agent's answer in a file, where none is kept there and the answer is what the agent owes on the commit
 * that its pack names: `commitOf` reads the commit that the answer names, and throws where the answer is in no form.
 * It gives what to tell the agent where the answer is not kept, and null where it is, or where one is kept already:
 * the first is the one recorded, and a later one replaces nothing, so that an agent started again changes nothing of
 * what the first one said. A reviewer's answer and an assessor's are kept by this one rule.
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
