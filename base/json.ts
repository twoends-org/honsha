// Reads the JSON objects of the plugin's own files and of other programs' reports. An error never repeats a word of the
// text, since a session may read it in the plugin's own voice: it gives the line and the column, and a key only through
// `shownKey`.

import { readFileSync } from "node:fs";
import { slashes } from "./text.ts";

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export type Json = Record<string, unknown>;

// For the report of another program: what is missing, or of another type, is read as empty.
export const asList = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
export const asText = (value: unknown): string => (typeof value === "string" ? value : "");
export const asObject = (value: unknown): Json => (isObject(value) ? value : {});

/**
 * A key is the file's text, and a session may read the error: a name that could hold a sentence or a line of its own is
 * not repeated.
 */
export function shownKey(key: string): string {
  return /^\w{1,40}$/.test(key) ? `"${key}"` : "a key whose name is no plain word";
}

export function parseObject(text: string, file: string, holds: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    // Node gives the position at the end of its message, and for some errors none.
    const at = /\(line (\d+) column (\d+)\)\s*$/.exec(error instanceof Error ? error.message : "");
    const where = at === null ? "" : `: it breaks at line ${at[1]}, column ${at[2]}`;
    throw new Error(`${file} is not JSON${where}`, { cause: error });
  }
  if (!isObject(parsed)) throw new Error(`${file} must hold one JSON object, ${holds}`);
  return parsed;
}

/**
 * Reads back a record that the plugin wrote in git's folder. A write that was cut short, or a hand, may have broken it,
 * and every later command would stop on it: so the error ends with `again`, the way out.
 */
export function readRecord<T>(file: string, again: string, isRecord: (value: unknown) => value is T): T {
  const shown = slashes(file);
  const text = readFileSync(file, "utf8");
  let parsed: Record<string, unknown>;
  try {
    parsed = parseObject(text, shown, "as the plugin writes it");
  } catch (error) {
    throw new Error(`${error instanceof Error ? error.message : String(error)}. ${again}`, { cause: error });
  }
  if (!isRecord(parsed)) throw new Error(`${shown} holds JSON, but not as the plugin writes it. ${again}`);
  return parsed;
}

/**
 * For an error of `readRecord` that stops nothing. One of the file system has a code and says no way out: the record
 * could not be written anew there either, as over a folder in its place, so it has to be taken away first.
 */
export function recordProblem(file: string, error: unknown, rewritten: string): string {
  const said = error instanceof Error ? error.message : String(error);
  const refused = error instanceof Error && "code" in error;
  return refused ? `${slashes(file)} cannot be read: ${said}. Take it away: ${rewritten}` : said;
}
