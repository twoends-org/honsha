// The UserPromptSubmit hook: a message came to the session. The platform starts it for the person's messages and for
// those that it sends itself, as the report of an agent, the message of another session or a prompt that the session
// scheduled for itself, and tells it of none who wrote it: it writes that in the session's transcript, after the hook
// has run. So the hook judges no text. Where the person's word is awaited, it notes the message, and the commands
// that need the word read who wrote it in the transcript (`scripts/lib/project.ts`). An input that it cannot read is
// noted as a message whose writer is not known, in the project of the folder that it runs in. At every message it
// records which transcript the session writes, which `honsha relay` reads by the session's id
// (`scripts/lib/sessions.ts`). It prints nothing: what it printed would be added to the message. It never ends with
// code 2, which would refuse the message.

import { statSync } from "node:fs";
import { git } from "./lib/git.ts";
import { readInput } from "./lib/hook.ts";
import { findProjectRoot } from "./lib/paths.ts";
import { type Heard, noteHeard } from "./lib/project.ts";
import { isSessionId, recordSession } from "./lib/sessions.ts";
import { isTranscriptPath } from "./lib/transcript.ts";

/**
 * The message as the platform gave it, where it can be read: an id that can name a file, and the absolute path of a
 * transcript, with how many bytes it holds now. The message's own line is written after, past them.
 */
function heardOf(id: unknown, transcript: unknown): Heard | null {
  if (typeof id !== "string" || !/^[\w-]{1,100}$/.test(id)) return null;
  if (typeof transcript !== "string" || !isTranscriptPath(transcript)) return null;
  const written = statSync(transcript, { throwIfNoEntry: false });
  return { prompt: id, transcript, from: written?.isFile() === true ? written.size : 0 };
}

try {
  // Nothing of an input that cannot be read names the message, nor the session's folder.
  const input = (readInput() ?? {}) as {
    cwd?: unknown;
    session_id?: unknown;
    prompt_id?: unknown;
    transcript_path?: unknown;
  };
  const root = findProjectRoot(typeof input.cwd === "string" && input.cwd !== "" ? input.cwd : process.cwd());
  if (root !== null && git(root, "rev-parse", "--git-dir") !== null) {
    const heard = heardOf(input.prompt_id, input.transcript_path);
    if (heard !== null && isSessionId(input.session_id)) recordSession(root, input.session_id, heard.transcript);
    noteHeard(root, heard);
  }
} catch (error) {
  process.stderr.write(`honsha: the prompt hook failed: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
