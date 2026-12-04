// Running other programs.
//
// `run` and `runSync` start an executable directly, without a shell, so arguments are never interpreted.
// On Windows that works for .exe programs (git, gh, node, claude) but not for .cmd shims such as pnpm or
// npx: run those through Node directly, or use `runShell` for a command line the project itself declared.
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { CliError } from "./errors.ts";

export interface RunOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  /** Text written to the program's standard input. */
  input?: string;
  /** Kill the program after this many milliseconds. */
  timeoutMs?: number;
  /** How both output streams are read; "latin1" keeps each byte as one character, for output that need not be UTF-8. */
  encoding?: "utf8" | "latin1";
}

export interface RunResult {
  /** The exit code; -1 when the program was killed or could not report one. */
  code: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

/** The shape of `run`. Commands receive one, so that tests can answer for the programs. */
export type Runner = (file: string, args: readonly string[], options?: RunOptions) => Promise<RunResult>;

const MAX_BUFFER = 256 * 1024 * 1024;

export function runSync(file: string, args: readonly string[], options: RunOptions = {}): RunResult {
  const result = spawnSync(file, args, {
    cwd: options.cwd,
    env: options.env,
    input: options.input,
    timeout: options.timeoutMs,
    encoding: options.encoding ?? "utf8",
    maxBuffer: MAX_BUFFER,
    windowsHide: true,
    shell: false,
  });
  const timedOut = errnoCode(result.error) === "ETIMEDOUT";
  if (result.error !== undefined && !timedOut) throw startError(file, options, result.error);
  return { code: result.status ?? -1, stdout: result.stdout, stderr: result.stderr, timedOut };
}

export const run: Runner = (file, args, options = {}) => start(file, args, options, false);

/** Runs a command line through the system shell. Only for command lines from trusted configuration. */
export function runShell(commandLine: string, options: RunOptions = {}): Promise<RunResult> {
  return start(commandLine, [], options, true);
}

/** Runs a program and returns its standard output; throws with its standard error when it fails. */
export function runOk(file: string, args: readonly string[], options: RunOptions = {}): string {
  const result = runSync(file, args, options);
  if (result.code !== 0) {
    const detail = programMessage(result);
    throw new CliError(`${file} ${args.join(" ")} failed (exit ${result.code})${detail === "" ? "" : `: ${detail}`}`);
  }
  return result.stdout;
}

/** What a program said: its standard error, else its standard output, trimmed. */
export function programMessage(result: RunResult): string {
  const stderr = result.stderr.trim();
  return stderr === "" ? result.stdout.trim() : stderr;
}

function start(file: string, args: readonly string[], options: RunOptions, shell: boolean): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    // stdio stays spawn's default: a pipe for each of the three.
    const child = spawn(file, args, {
      cwd: options.cwd,
      env: options.env,
      windowsHide: true,
      shell,
    });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    child.stdout.setEncoding(options.encoding ?? "utf8").on("data", (chunk: string) => (stdout += chunk));
    child.stderr.setEncoding(options.encoding ?? "utf8").on("data", (chunk: string) => (stderr += chunk));
    const timer =
      options.timeoutMs === undefined
        ? undefined
        : setTimeout(() => {
            timedOut = true;
            child.kill();
          }, options.timeoutMs);
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(startError(file, options, error));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? -1, stdout, stderr, timedOut });
    });
    child.stdin.on("error", () => {
      // The program may exit before reading its input; that is not an error here.
    });
    child.stdin.end(options.input ?? "");
  });
}

/** Node reports a missing working folder like a missing program: ENOENT. */
function startError(file: string, options: RunOptions, error: Error): Error {
  if (errnoCode(error) !== "ENOENT") return error;
  if (options.cwd !== undefined && !existsSync(options.cwd)) return new CliError(`the working folder is missing: ${options.cwd}`);
  return new CliError(`program not found: ${file}`);
}

function errnoCode(error: Error | undefined): unknown {
  return error !== undefined && "code" in error ? error.code : undefined;
}
