// The UserPromptSubmit hook: a message came to the session. The platform starts it for the person's messages and for
// those that it sends itself, as the report of an agent or the message of another session, and tells it of none who
// wrote it: it writes that in the session's transcript, after the hook has run. So the hook judges no text. Where the
// person's word is awaited, it notes the message, and the commands that need the word read who wrote it in the
// transcript (`scripts/lib/project.ts`). An input that it cannot read is noted as a message whose writer is not known,
// in the project of the folder that it runs in. It prints nothing: what it printed would be added to the message. It
// never ends with code 2, which would refuse the message.

import { statSync } from "node:fs";
import { extname, isAbsolute } from "node:path";
import { git } from "./lib/git.ts";
import { readInput } from "./lib/hook.ts";
import { findProjectRoot } from "./lib/paths.ts";
import { type Heard, isScheduled, noteHeard, noteScheduled } from "./lib/project.ts";

/**
 * The message as the platform gave it, where it can be read: an id that can name a file, and the absolute path of a
 * transcript, with how many bytes it holds now. The message's own line is written after, past them.
 */
function heardOf(id: unknown, transcript: unknown): Heard | null {
  if (typeof id !== "string" || !/^[\w-]{1,100}$/.test(id)) return null;
  if (typeof transcript !== "string" || !isAbsolute(transcript) || extname(transcript) !== ".jsonl") return null;
  const written = statSync(transcript, { throwIfNoEntry: false });
  return { prompt: id, transcript, from: written?.isFile() === true ? written.size : 0 };
}

try {
  // Nothing of an input that cannot be read names the message, nor the session's folder.
  const input = (readInput() ?? {}) as {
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
    else noteHeard(root, heardOf(input.prompt_id, input.transcript_path));
  }
} catch (error) {
  process.stderr.write(`honsha: the prompt hook failed: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
