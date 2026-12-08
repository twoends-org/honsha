// The UserPromptSubmit hook: the person wrote in the session. It records only that, for the commands that let the
// session go on by itself up to a limit and for the close of a work, which runs on the person's word alone, and
// prints nothing: what it printed would be added to the person's message.
// It never ends with code 2, which would refuse the message.

import { readFileSync } from "node:fs";
import { git } from "./lib/git.ts";
import { findProjectRoot } from "./lib/paths.ts";
import { isScheduled, noteScheduled, personWrote } from "./lib/project.ts";

/**
 * The platform starts this hook for messages that the person did not write too, and says of none who wrote it: the
 * text is all there is to go by. The notice that an agent or a command of the session's own has finished, which the
 * session can cause by itself, and what another session sends, open with a tag: `<task-notification>`,
 * `<cross-session-message from="…">`. So does whatever the platform sends next, under a name that is not known yet:
 * a message whose first character that shows is `<` is not the person's. One of theirs that opens so costs them one
 * more message.
 */
function isTagged(prompt: string): boolean {
  return /^[\s\u200B\u2060\u180E]*</u.test(prompt);
}

try {
  const input = JSON.parse(readFileSync(0, "utf8")) as { cwd?: unknown; prompt?: unknown };
  const root = findProjectRoot(typeof input.cwd === "string" && input.cwd !== "" ? input.cwd : process.cwd());
  const { prompt } = input;
  if (
    root !== null &&
    typeof prompt === "string" &&
    !isTagged(prompt) &&
    git(root, "rev-parse", "--git-dir") !== null
  ) {
    // A message that a session scheduled for itself has no tag: the hook of the tools that schedule one noted it. It
    // may come again, so the note is made of today.
    if (isScheduled(root, prompt)) noteScheduled(root, prompt);
    else personWrote(root);
  }
} catch (error) {
  process.stderr.write(`honsha: the prompt hook failed: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
