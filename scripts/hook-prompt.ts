// The UserPromptSubmit hook: the person wrote in the session. It records only that, for the commands that let the
// session go on by itself up to a limit and for the close of a work, which runs on the person's word alone, and
// prints nothing: what it printed would be added to the person's message.
// It never ends with code 2, which would refuse the message.

import { readFileSync } from "node:fs";
import { git } from "./lib/git.ts";
import { findProjectRoot } from "./lib/paths.ts";
import { personWrote } from "./lib/project.ts";

/**
 * The platform starts this hook for its own messages too, with nothing but the text to tell them from the person's:
 * the notice that an agent or a command of the session's own has finished, for instance, which the session can cause
 * by itself. Those open with a tag, as `<task-notification>`. A message of the person's that opens with one is taken
 * for the platform's, which costs them one more message.
 */
function isThePersons(prompt: unknown): boolean {
  return typeof prompt === "string" && !/^\s*<[a-z][a-z0-9-]*>/i.test(prompt);
}

try {
  const input = JSON.parse(readFileSync(0, "utf8")) as { cwd?: unknown; prompt?: unknown };
  const root = findProjectRoot(typeof input.cwd === "string" && input.cwd !== "" ? input.cwd : process.cwd());
  if (root !== null && isThePersons(input.prompt) && git(root, "rev-parse", "--git-dir") !== null) personWrote(root);
} catch (error) {
  process.stderr.write(`honsha: the prompt hook failed: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
