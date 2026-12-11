// What a session's transcript says of who wrote a message. The platform writes each message there, after the hooks of
// the message have run, with the id that it gave them: `promptId`, and `turnPromptId` where the message started a
// turn of its own. Its `origin.kind` says where it came from: `human` where a person typed it, another kind for what
// the platform sends, as the report of an agent, the message of another session or the notice of a task. The form is
// not documented, so what the transcript does not say plainly is not known, and is never taken for a person's.

import { readFileSync } from "node:fs";
import { extname, isAbsolute } from "node:path";
import { isObject } from "./json.ts";

export type Writer = "person" | "other" | "unknown";

/** The origin of an entry of the transcript, where it is a message and says one. */
function originOf(entry: Record<string, unknown>): string | null {
  const { origin } = entry;
  return entry.type === "user" && isObject(origin) && typeof origin.kind === "string" ? origin.kind : null;
}

/** Who wrote the message with this id, as the transcript at this absolute path says. */
export function writtenBy(transcript: string, prompt: string): Writer {
  if (!isAbsolute(transcript) || extname(transcript) !== ".jsonl") return "unknown";
  let text: string;
  try {
    text = readFileSync(transcript, "utf8");
  } catch {
    // Not written yet, or no file: nothing is said of the message.
    return "unknown";
  }
  // The lines of the message's own turn decide. A notice that came inside a turn has the turn's id and none of its
  // own; a line that a resumed session copied keeps the turn that it was first written in, and says nothing of the
  // message whose id it took.
  const own: string[] = [];
  const inside: string[] = [];
  for (const line of text.split("\n")) {
    if (!line.includes(prompt)) continue;
    let entry: unknown;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    if (!isObject(entry) || entry.promptId !== prompt) continue;
    const origin = originOf(entry);
    if (origin === null) continue;
    (entry.turnPromptId === prompt ? own : inside).push(origin);
  }
  if (own.length > 0) return own.every((origin) => origin === "human") ? "person" : "other";
  return inside.length > 0 && !inside.includes("human") ? "other" : "unknown";
}
