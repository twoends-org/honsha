// What the hooks share: how one reads what the platform gives it, and how one that can refuse ends. The platform
// writes the input, and no person: a hook reads it through `readInput`, and each field it reads it checks itself. A
// guard that cannot read its input cannot judge the call, so in a project that has joined it refuses it.

import { readFileSync } from "node:fs";
import { git } from "./git.ts";
import { isObject } from "./json.ts";
import { findProjectRoot } from "./paths.ts";

/**
 * The one JSON object that the platform gave the hook on stdin, or null for anything else: no input, no JSON, a list,
 * `null`, or a read that fails. The parser's error is never given: it quotes a piece of the text, and what a hook says
 * reaches the session in the plugin's voice.
 */
export function readInput(): Record<string, unknown> | null {
  try {
    const input: unknown = JSON.parse(readFileSync(0, "utf8"));
    return isObject(input) ? input : null;
  } catch {
    return null;
  }
}

/**
 * A guard's refusal of an input that it cannot read, where one of `folders` is in a project that has joined, and null
 * elsewhere: outside a project the plugin judges nothing. `cannot` says what the guard cannot do without the input, as
 * "read this command". Without the input the guard knows no folder of the session's: `folders` is the hook's own,
 * unless the hook knows more.
 */
export function unreadRefusal(cannot: string, folders: string[] = [process.cwd()]): string | null {
  const joined = folders.some((folder) => {
    const root = folder === "" ? null : findProjectRoot(folder);
    return root !== null && git(root, "rev-parse", "--git-dir") !== null;
  });
  if (!joined) return null;
  return `the platform gave this hook an input that is no JSON object, so it cannot ${cannot}, and refuses it. Tell the person: the plugin cannot read what this version of Claude Code gives its hooks.`;
}

/**
 * Ends the hook by what `refusal` gives: a reason ends it with code 2 and the reason on stderr, which the platform
 * gives to the session, and null lets through. An error of the hook itself stops nothing: it ends the hook with code
 * 1 and is shown, after `failed`, which says what failed and what goes on.
 */
export function endHook(failed: string, refusal: () => string | null): void {
  try {
    const reason = refusal();
    if (reason !== null) {
      process.stderr.write(`honsha: ${reason}\n`);
      process.exitCode = 2;
    }
  } catch (error) {
    process.stderr.write(`honsha: ${failed}: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
