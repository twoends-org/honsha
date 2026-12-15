// What a session's transcript says of who wrote a message. The platform writes each message there after the hooks of
// the message have run, with the id that it gave them: `promptId`, and `turnPromptId` where the message starts a turn
// of its own. Its `origin.kind` says where it came from: `human` where a person typed it, another kind for what the
// platform sends, as the report of an agent, the message of another session or the notice of a task. A message that
// the platform sends with no origin, as the prompt that a session scheduled for itself or the brief of a session that
// another started, has a `turnOrigin` instead, which is not `human`: the transcript alone tells it from the person's.
// The form is not documented, so what the transcript does not say plainly is not known, and is never taken for a
// person's: only `origin.kind` says that a person wrote a message, and `turnOrigin` only ever says that one did not.
//
// The person may write in another session of the machine instead, which relays their word: its message to this one
// holds the line that `honsha relay` printed there, `relayed-word <id> <path>`, where the id is the `uuid` of the line
// of their message in that session's transcript, at that path. This file reads the line of the relay, and that line of
// the other transcript: what the relay must show to be the person's word, `scripts/lib/project.ts` decides.

import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import { extname, isAbsolute } from "node:path";
import { isObject } from "./json.ts";

export type Writer = "person" | "other" | "unknown";

/** Whether a path can be a session's transcript: the absolute path of a `.jsonl` file. */
export function isTranscriptPath(path: string): boolean {
  return isAbsolute(path) && extname(path) === ".jsonl";
}

/** The most of another session's transcript that is read: a day of work writes some ten megabytes. */
const MOST_READ = 256 * 1024 * 1024;

/** What the transcript at this path holds past its first `from` bytes, or null where that cannot be read. */
function readPast(transcript: string, from: number): string | null {
  let descriptor: number | undefined;
  try {
    descriptor = openSync(transcript, "r");
    const size = fstatSync(descriptor).size;
    if (!Number.isSafeInteger(from) || from < 0 || from > size || size - from > MOST_READ) return null;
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

/** The entries of the text's lines that hold this word, as the platform wrote them: a line that is no JSON is none. */
function entriesWith(text: string, word: string): Record<string, unknown>[] {
  const entries: Record<string, unknown>[] = [];
  for (const line of text.split("\n")) {
    if (!line.includes(word)) continue;
    try {
      const entry: unknown = JSON.parse(line);
      if (isObject(entry)) entries.push(entry);
    } catch {
      // Cut short, or no line of the platform's.
    }
  }
  return entries;
}

/** The kind of the entry's origin, or null where it names none. */
function kindOf(entry: Record<string, unknown>): string | null {
  const { origin } = entry;
  return isObject(origin) && typeof origin.kind === "string" ? origin.kind : null;
}

/**
 * The message's own line, and the kinds of the lines inside its turn that carry its id. Its own line is the first,
 * past the point where its hook ran, that holds its id as the id of its turn too. A notice that comes inside a turn
 * carries the turn's id and none of its own, and a line that a resumed session copied keeps the turn that it was
 * first written in.
 */
function linesOf(text: string, prompt: string): { own: Record<string, unknown> | null; inside: string[] } {
  const inside: string[] = [];
  for (const entry of entriesWith(text, prompt)) {
    if (entry.type !== "user" || entry.promptId !== prompt) continue;
    if (entry.turnPromptId === prompt) return { own: entry, inside };
    const kind = kindOf(entry);
    if (kind !== null) inside.push(kind);
  }
  return { own: null, inside };
}

/**
 * Who wrote the message with this id, as the transcript at this path says past the `from` bytes that it held when the
 * message's hook ran: the platform writes the message after.
 */
export function writtenBy(transcript: string, prompt: string, from: number): Writer {
  const text = readPast(transcript, from);
  if (text === null) return "unknown";
  const { own, inside } = linesOf(text, prompt);
  if (own === null) return inside.length > 0 && !inside.includes("human") ? "other" : "unknown";
  const kind = kindOf(own);
  if (kind !== null) return kind === "human" ? "person" : "other";
  // A line with no origin of its own, as the prompt of a schedule or the brief of a started session: the origin of the
  // turn that it started makes it another's, where it names one other than the person's, and never theirs.
  const { turnOrigin } = own;
  return typeof turnOrigin === "string" && turnOrigin !== "human" ? "other" : "unknown";
}

/** A message of the person's in another session, as a relay names it: the `uuid` of its line, and the transcript. */
export interface Relay {
  id: string;
  transcript: string;
}

const RELAY_WORD = "relayed-word";

/** The id of a line in a relay: what can name a file, as the platform's `uuid` does. */
const RELAY_ID = /^[\w-]{1,100}$/;

/**
 * The line of a relay: it names the line of the person's message by its `uuid` in the transcript at this path, written
 * with forward slashes, which every system reads, and which no shell or text in between takes for a sign of its own.
 */
export function relayLine(id: string, transcript: string): string {
  return `${RELAY_WORD} ${id} ${transcript.replaceAll("\\", "/")}`;
}

/**
 * The first line of a relay in a text, written as `relayLine` writes it, or null. The path runs to the first `.jsonl`
 * that ends a word, so that a path with spaces is read whole and a quote or a backtick around the line is not.
 */
function relayOf(text: string): Relay | null {
  const found = /relayed-word[ \t]+(\S+)[ \t]+([^\n]+?\.jsonl)(?=$|[\s`'"])/m.exec(text);
  if (found === null) return null;
  const [, id = "", transcript = ""] = found;
  return RELAY_ID.test(id) ? { id, transcript } : null;
}

/**
 * The person's message that this one relays, where its own line, past the `from` bytes that the transcript held when
 * its hook ran, says that another session sent it, and its body holds the line of a relay; else null. Another
 * session's message is `peer`, and the platform marks how it came: through the app's messages between sessions
 * (`hostInjected`), or through the local channel between them, as when a session sends one by the other's name
 * (`verifiedLocal`). A subagent's report is `peer` too, is marked `handback`, and is never one of them; a message of
 * another session that came inside a turn has no line of its own, and relays nothing.
 */
export function relayIn(transcript: string, prompt: string, from: number): Relay | null {
  const text = readPast(transcript, from);
  if (text === null) return null;
  const { own } = linesOf(text, prompt);
  if (own === null) return null;
  const { origin } = own;
  if (!isObject(origin) || origin.kind !== "peer" || origin.handback === true) return null;
  if (origin.hostInjected !== true && origin.verifiedLocal !== true) return null;
  return typeof origin.body === "string" ? relayOf(origin.body) : null;
}

/** A message as a transcript holds it: who wrote it, when, in milliseconds since 1970, and its text. */
export interface Said {
  writer: Writer;
  at: number;
  text: string;
}

/** The words of a message's line: its text, or the parts of it that are text, one a line. */
function wordsOf(entry: Record<string, unknown>): string {
  const { message } = entry;
  const content = isObject(message) ? message.content : null;
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .filter((part): part is Record<string, unknown> => isObject(part) && part.type === "text")
    .map((part) => (typeof part.text === "string" ? part.text : ""))
    .join("\n");
}

/** What a line says of its message, or null where its time cannot be read. */
function saidOf(entry: Record<string, unknown>): Said | null {
  const at = typeof entry.timestamp === "string" ? Date.parse(entry.timestamp) : Number.NaN;
  if (Number.isNaN(at)) return null;
  const kind = kindOf(entry);
  const writer = entry.type !== "user" ? "other" : kind === null ? "unknown" : kind === "human" ? "person" : "other";
  return { writer, at, text: wordsOf(entry) };
}

/**
 * What the transcript at this path says of the line whose `uuid` is this id: the first that holds it. Null where the
 * transcript, the line or its time cannot be read.
 */
export function relayedMessage(transcript: string, id: string): Said | null {
  const text = readPast(transcript, 0);
  if (text === null) return null;
  const entry = entriesWith(text, id).find((each) => each.uuid === id);
  return entry === undefined ? null : saidOf(entry);
}

/**
 * The person's latest message in the transcript at this path: the last line whose origin is `human`, whose `uuid` can
 * name it in a relay, and whose time can be read. Null where there is none, or the transcript cannot be read.
 */
export function latestOfPerson(transcript: string): { id: string; at: number; text: string } | null {
  const text = readPast(transcript, 0);
  if (text === null) return null;
  const entries = entriesWith(text, '"human"');
  for (const entry of entries.toReversed()) {
    if (entry.type !== "user" || kindOf(entry) !== "human") continue;
    const said = saidOf(entry);
    if (said === null || typeof entry.uuid !== "string" || !RELAY_ID.test(entry.uuid)) continue;
    return { id: entry.uuid, at: said.at, text: said.text };
  }
  return null;
}
