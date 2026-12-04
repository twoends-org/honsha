// Reading and writing JSON files with clear errors. Writes are atomic: a reader never sees half a file.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { CliError, errorMessage } from "./errors.ts";

export function readJsonFile(file: string): unknown {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (error) {
    throw new CliError(`cannot read ${file}: ${errorMessage(error)}`);
  }
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    // The parser's message can quote the text, and a broken settings file may hold a token: only the place is said.
    const [, line, column] = /\(line (\d+) column (\d+)\)/.exec(errorMessage(error)) ?? [];
    throw new CliError(
      `${file} is not valid JSON${
        line === undefined || column === undefined ? "" : ` (line ${line}, column ${column})`
      }`,
    );
  }
}

/** Like readJsonFile, but returns undefined when the file does not exist. */
export function readJsonFileIfExists(file: string): unknown {
  return existsSync(file) ? readJsonFile(file) : undefined;
}

export function writeJsonFile(file: string, data: unknown): void {
  mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(temp, `${JSON.stringify(data, null, 2)}\n`, "utf8");
  renameSync(temp, file);
}

/** The value of a JSON text, or undefined when the text is not JSON (JSON.parse never returns undefined). */
export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

type Types = { string: string; number: number; boolean: boolean };

/** Whether `value` is an object whose `fields` have these `typeof` types; its other fields are not checked. */
export function hasFields<const S extends Record<string, keyof Types>>(
  value: unknown,
  fields: S,
): value is Record<string, unknown> & { [K in keyof S]: Types[S[K]] } {
  return isRecord(value) && Object.entries(fields).every(([key, type]) => typeof value[key] === type);
}

export function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}
