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

/** A session's transcript that holds these lines, and its path. */
export function sessionTranscript(lines: string[]): string {
  const path = join(temporaryFolder(), "session.jsonl");
  writeFileSync(path, "");
  for (const each of lines) addLine(path, each);
  return path;
}

/** The platform writes one more line in the transcript. */
export function addLine(transcript: string, entry: string): void {
  appendFileSync(transcript, `${entry}\n`);
}
