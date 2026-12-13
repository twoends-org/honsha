// What a session's transcript says of who wrote a message. The platform writes each message there after the hooks of
// the message have run, with the id that it gave them: `promptId`, and `turnPromptId` where the message starts a turn
// of its own. Its `origin.kind` says where it came from: `human` where a person typed it, another kind for what the
// platform sends, as the report of an agent, the message of another session or the notice of a task. A message that
// the platform sends with no origin, as the prompt that a session scheduled for itself or the brief of a session that
// another started, has a `turnOrigin` instead, which is not `human`: the transcript alone tells it from the person's.
// The form is not documented, so what the transcript does not say plainly is not known, and is never taken for a
// person's: only `origin.kind` says that a person wrote a message, and `turnOrigin` only ever says that one did not.

import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import { isObject } from "./json.ts";

export type Writer = "person" | "other" | "unknown";

/** What the transcript at this path holds past its first `from` bytes, or null where that cannot be read. */
function readPast(transcript: string, from: number): string | null {
  let descriptor: number | undefined;
  try {
    descriptor = openSync(transcript, "r");
    const size = fstatSync(descriptor).size;
    if (!Number.isSafeInteger(from) || from < 0 || from > size) return null;
    const bytes = Buffer.alloc(size - from);
    let read = 0;
    while (read < bytes.length) {
      const got = readSync(descriptor, bytes, read, bytes.length - read, from + read);
      if (got === 0) break;
      read += got;
    }
    return bytes.subarray(0, read).toString("utf8");
  } catch {
    // Not written yet, or no file: nothing is said of the message.
    return null;
  } finally {
    if (descriptor !== undefined) closeSync(descriptor);
  }
}

/**
 * Who wrote the message with this id, as the transcript at this path says past the `from` bytes that it held when the
 * message's hook ran: the platform writes the message after.
 */
export function writtenBy(transcript: string, prompt: string, from: number): Writer {
  const text = readPast(transcript, from);
  if (text === null) return "unknown";
  // The message's own line is the first that holds its id as the id of its turn too, and its origin decides. A notice
  // that comes inside a turn carries the turn's id and none of its own, and a line that a resumed session copied keeps
  // the turn that it was first written in.
  const inside: string[] = [];
  for (const line of text.split("\n")) {
    if (!line.includes(prompt)) continue;
    let entry: unknown;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    if (!isObject(entry) || entry.type !== "user" || entry.promptId !== prompt) continue;
    const { origin } = entry;
    const kind = isObject(origin) && typeof origin.kind === "string" ? origin.kind : null;
    if (entry.turnPromptId === prompt) {
      if (kind !== null) return kind === "human" ? "person" : "other";
      // A line with no origin of its own, as the prompt of a schedule or the brief of a started session: the origin
      // of the turn that it started makes it another's, where it names one other than the person's, and never theirs.
      const { turnOrigin } = entry;
      return typeof turnOrigin === "string" && turnOrigin !== "human" ? "other" : "unknown";
    }
    if (kind !== null) inside.push(kind);
  }
  return inside.length > 0 && !inside.includes("human") ? "other" : "unknown";
}
