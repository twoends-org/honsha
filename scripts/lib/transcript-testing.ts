// A session's transcript for the tests, in the form that the platform writes: one JSON object a line, appended as the
// session goes on.

import { appendFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { temporaryFolder } from "./testing.ts";

/** One line of a transcript, of whatever entry. */
export const line = (entry: Record<string, unknown>): string => JSON.stringify(entry);

/** The line of a message that started a turn of its own, as the platform writes it after the message's hook ran. */
export const message = (id: string, kind: string, text: string): string =>
  line({
    type: "user",
    message: { role: "user", content: [{ type: "text", text }] },
    promptId: id,
    turnPromptId: id,
    origin: { kind },
  });

/**
 * The line of a message that the platform sent and wrote no origin of its own for, only the origin of the turn that it
 * started: `scheduled` for the prompt of a `CronCreate`, which it marks as its own, and `host_synthetic` for the brief
 * of a session that another session started.
 */
export const platformTurn = (id: string, turn: string, text: string): string =>
  line({
    type: "user",
    ...(turn === "scheduled" ? { isMeta: true } : {}),
    message: { role: "user", content: [{ type: "text", text }] },
    promptId: id,
    turnPromptId: id,
    turnOrigin: turn,
  });

/**
 * The line of a message that another session sent, as Claude Code 2.1.345 writes it in the transcript of the session
 * that gets it: its body is the other session's words, which the line also holds inside the platform's own.
 */
export const fromSession = (id: string, body: string, channel: "app" | "local" = "app"): string =>
  line({
    type: "user",
    isMeta: true,
    message: {
      role: "user",
      content: `Another Claude session sent a message:\n<cross-session-message from="local_1" from-name="other">\n${body}\n</cross-session-message>`,
    },
    promptId: id,
    turnPromptId: id,
    // Through the app's messages between sessions, or through the local channel between them, when a session sends
    // one by the other's name.
    origin:
      channel === "app"
        ? { kind: "peer", from: "local_1", name: "other", body, hostInjected: true }
        : {
            kind: "peer",
            from: "uds:\\\\.\\pipe\\LOCAL\\cc-msg-1",
            msg_id: "m-1",
            name: "other",
            fromSession: "local_1",
            fromMode: "prompting",
            body,
            verifiedLocal: true,
          },
    turnOrigin: "peer",
  });

/**
 * The line of a message that the person typed, as the transcript of the session where they typed it holds it, with
 * the line's own `uuid` and the time that the platform wrote: `kind` is the origin that it records.
 */
export const typed = (uuid: string, text: unknown, timestamp: string, kind = "human"): string =>
  line({
    type: "user",
    message: { role: "user", content: text },
    uuid,
    timestamp,
    promptId: `p-${uuid}`,
    turnPromptId: `p-${uuid}`,
    origin: { kind },
    turnOrigin: kind,
  });

/** A session's transcript that holds these lines, and its path. */
export function sessionTranscript(lines: string[], name = "session"): string {
  const path = join(temporaryFolder(), `${name}.jsonl`);
  writeFileSync(path, "");
  for (const each of lines) addLine(path, each);
  return path;
}

/** The platform writes one more line in the transcript. */
export function addLine(transcript: string, entry: string): void {
  appendFileSync(transcript, `${entry}\n`);
}
