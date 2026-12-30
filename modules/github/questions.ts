// The questions to GitHub that more than one of this module's files asks, and how an answer is kept so that none is asked
// twice.

import { type Answer, type Ask, unknownBy } from "../../base/host.ts";
import { isObject } from "../../base/json.ts";
import type { Said } from "../../base/module.ts";

/** gh itself writes in this address the repository that it is told of (`namedBy` in `github.ts`). */
export const REPOSITORY = "repos/{owner}/{repo}";

/** All that anyone here reads at the repository's own address. A field that GitHub leaves out is null. */
export const OF_REPOSITORY = [
  REPOSITORY,
  "--jq",
  "{private, default_branch, admin: .permissions.admin, allow_squash_merge, allow_merge_commit, allow_rebase_merge, " +
    "squash_merge_commit_title, delete_branch_on_merge}",
];

/**
 * The `--jq` of an answer that is a list. That of an object would list its values, or count them, so that an empty one
 * passed for an empty list. Of what is no list gh prints `false`, which nobody here takes for an answer.
 */
export const ofList = (filter: string): string => `if type == "array" then ${filter} else false end`;

/** Undefined where gh ended with an error or printed no JSON. */
export function parsed(answer: Answer): unknown {
  if (answer.status !== 0) return undefined;
  try {
    return JSON.parse(answer.stdout);
  } catch {
    return undefined;
  }
}

/** Reads a field that is true or false in the answer to `OF_REPOSITORY`. */
export function eitherOf<Yes extends string, No extends string>(
  answer: Answer,
  field: "private" | "admin",
  yes: Yes,
  no: No,
): Said<Yes | No> {
  const held = parsed(answer);
  const said = isObject(held) ? held[field] : undefined;
  return said === true ? yes : said === false ? no : unknownBy(answer);
}

/** Several things are read of one answer, so each question is asked once, until something is written. */
export interface Remembering {
  read(...args: string[]): Answer;
  write: Ask;
  forget(): void;
  /** Asks together those that were not asked yet, and keeps what GitHub answers. */
  ahead(questions: string[][]): void;
}

export function remembering(ask: Ask): Remembering {
  const kept = new Map<string, Answer>();
  return {
    read(...args) {
      const key = JSON.stringify(args);
      const answer = kept.get(key) ?? ask(args);
      kept.set(key, answer);
      return answer;
    },
    write(args, input) {
      kept.clear();
      return ask(args, input);
    },
    forget: () => kept.clear(),
    ahead(questions) {
      const missing = questions.filter((args) => !kept.has(JSON.stringify(args)));
      ask.together?.(missing).forEach((answer, at) => kept.set(JSON.stringify(missing[at]), answer));
    },
  };
}
