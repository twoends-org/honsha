// Which transcript each session of a project writes. The platform tells the hook of a message the session's id and
// the path of its transcript; a command that the session runs learns the id alone, from its environment. So the hook
// writes the path down here, and `honsha relay` reads it back by the id. The record is in the plugin's folder that every
// worktree shares, one file a session, named by its id, so that a session that moves between worktrees finds it, and
// hooks that run at once lose none. The newest twenty are kept.

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { extname, isAbsolute, join } from "node:path";
import { sharedStateFolder } from "./project.ts";

const SESSIONS = "session-transcripts";
const SESSIONS_MOST = 20;

/** What can name a session's file: the platform's ids are made of these signs. */
const SESSION_ID = /^[\w-]{1,100}$/;

/** Whether the platform's id of a session can name its record. */
export function isSessionId(session: unknown): session is string {
  return typeof session === "string" && SESSION_ID.test(session);
}

/** Whether a path can be a session's transcript: the absolute path of a `.jsonl` file. */
export function isTranscriptPath(path: string): boolean {
  return isAbsolute(path) && extname(path) === ".jsonl";
}

/** The session with this id writes the transcript at this path. */
export function recordSession(root: string, session: string, transcript: string): void {
  if (!isSessionId(session)) throw new Error(`the session's id "${session}" cannot name a file`);
  if (!isTranscriptPath(transcript)) throw new Error(`"${transcript}" is no absolute path of a transcript`);
  const folder = join(sharedStateFolder(root), SESSIONS);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, session), `${transcript}\n`);
  const records = readdirSync(folder)
    .map((name) => join(folder, name))
    .map((record) => ({ record, time: statSync(record, { throwIfNoEntry: false })?.mtimeMs ?? 0 }))
    .toSorted((one, other) => other.time - one.time);
  for (const { record } of records.slice(SESSIONS_MOST)) rmSync(record, { force: true });
}

/** The transcript that the session with this id writes, as the hook of its last message here recorded it, or null. */
export function transcriptOfSession(root: string, session: string): string | null {
  if (!isSessionId(session)) return null;
  const record = join(sharedStateFolder(root), SESSIONS, session);
  if (!existsSync(record)) return null;
  const transcript = readFileSync(record, "utf8").trim();
  return isTranscriptPath(transcript) ? transcript : null;
}
