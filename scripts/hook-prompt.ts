// The UserPromptSubmit hook: a message came to the session. The platform starts it for the person's messages and for
// those that it sends itself, as the report of an agent or the message of another session, and tells it of none who
// wrote it: it writes that in the session's transcript, after the hook has run. So the hook judges no text. Where the
// person's word is awaited, it notes the message, and the commands that need the word read who wrote it in the
// transcript (`scripts/lib/project.ts`). It prints nothing: what it printed would be added to the message. It never
// ends with code 2, which would refuse the message.

import { readFileSync } from "node:fs";
import { git } from "./lib/git.ts";
import { findProjectRoot } from "./lib/paths.ts";
import { isScheduled, noteHeard, noteScheduled, wordAwaited } from "./lib/project.ts";

try {
  const input = JSON.parse(readFileSync(0, "utf8")) as {
    cwd?: unknown;
    prompt?: unknown;
    prompt_id?: unknown;
    transcript_path?: unknown;
  };
  const root = findProjectRoot(typeof input.cwd === "string" && input.cwd !== "" ? input.cwd : process.cwd());
  const { prompt } = input;
  if (root !== null && git(root, "rev-parse", "--git-dir") !== null) {
    // A message that a session scheduled for itself: the hook of the tools that schedule one noted it. It may come
    // again, so the note is made of today.
    if (typeof prompt === "string" && isScheduled(root, prompt)) noteScheduled(root, prompt);
    else if (wordAwaited(root)) noteHeard(root, input.prompt_id, input.transcript_path);
  }
} catch (error) {
  process.stderr.write(`honsha: the prompt hook failed: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
