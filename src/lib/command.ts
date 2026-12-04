// The shape of a command module. Its helpers live in src/commands/<name>/: `honsha help` fails on a file in
// src/commands/ that is not a command. Each command lives in src/commands/<name>.ts and exports these two names:
//
//   export const summary = "One line for `honsha help`.";
//   export async function run(args: string[]): Promise<number> { ... return EXIT.ok; }
//
// `args` are the words after the command name; parse them with parseCommandArgs. Return an exit code from EXIT,
// or throw a CliError. A command with sub-commands (`host setup`, `project add`) reads the first word of `args`.
import { parseArgs, type ParseArgsConfig } from "node:util";
import { errorMessage, usageError } from "./errors.ts";
import { isRecord } from "./json.ts";

export interface Command {
  summary: string;
  run(args: string[]): Promise<number> | number;
}

export function isCommand(value: unknown): value is Command {
  return isRecord(value) && typeof value["summary"] === "string" && typeof value["run"] === "function";
}

/** node:util parseArgs; arguments it refuses are a usage error (exit 64), followed by the command's `usage`. */
export function parseCommandArgs<T extends ParseArgsConfig>(config: T, usage: string): ReturnType<typeof parseArgs<T>> {
  try {
    return parseArgs(config);
  } catch (error) {
    throw usageError(`${errorMessage(error)}\n${usage}`);
  }
}
