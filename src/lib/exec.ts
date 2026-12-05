// Running other programs.
//
// `run` and `runSync` start an executable directly, without a shell, so arguments are never interpreted.
// On Windows that works for .exe programs (git, gh, node, claude) but not for .cmd shims such as pnpm or
// npx: run those through Node directly, or use `runShell` for a command line the project itself declared.
import { execFile, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { CliError } from "./errors.ts";
import { quoted } from "./quoted.ts";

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

/** The most output a program may give `run` or `runSync` on one stream, in bytes; more ends it and fails the run. */
export const MAX_BUFFER = 256 * 1024 * 1024;

export function runSync(file: string, args: readonly string[], options: RunOptions = {}): RunResult {
  const { cwd, env, input, timeoutMs: timeout, encoding = "utf8" } = options;
  const result = spawnSync(file, args, {
    cwd,
    env,
    input,
    timeout,
    encoding,
    maxBuffer: MAX_BUFFER,
    windowsHide: true,
    shell: false,
  });
  const timedOut = errnoCode(result.error) === "ETIMEDOUT";
  if (errnoCode(result.error) === "ENOBUFS") throw overflow(file);
  if (result.error !== undefined && !timedOut) throw startError(file, options, result.error);
  return { code: result.status ?? -1, stdout: result.stdout, stderr: result.stderr, timedOut };
}

export const run: Runner = (file, args, options = {}) => start(file, args, options, false);

/** Runs a command line through the system shell. Only for command lines from trusted configuration. */
export const runShell = (commandLine: string, options: RunOptions = {}): Promise<RunResult> =>
  start(commandLine, [], options, true);

/** Runs a program and returns its standard output; throws its `failure` when it fails. */
export function runOk(file: string, args: readonly string[], options: RunOptions = {}): string {
  const result = runSync(file, args, options);
  if (result.code !== 0) throw failure(`${file} ${args.join(" ")}`, result);
  return result.stdout;
}

/** What a program said: its standard error, else its standard output, trimmed. */
export function programMessage(result: RunResult): string {
  return result.stderr.trim() === "" ? result.stdout.trim() : result.stderr.trim();
}

/** The error of a program that failed: what ran, its exit code, and what it said through `quoted` (lib/quoted.ts). */
export function failure(what: string, result: RunResult): CliError {
  const said = quoted(programMessage(result));
  return new CliError(`${what} failed (exit ${result.code})${said === "" ? "" : `: ${said}`}`);
}

function start(file: string, args: readonly string[], options: RunOptions, shell: boolean): Promise<RunResult> {
  const { cwd, env, timeoutMs: timeout, encoding = "utf8" } = options;
  return new Promise((resolve, reject) => {
    // Past the timeout or MAX_BUFFER bytes on a stream, execFile stops reading and kills the program, with
    // `child.kill()`, which nothing else here calls; the cap is handled first: so `killed` says it timed out, also
    // when the program caught the signal and exited with 0. execFile's error carries a code: an errno or Node's own
    // code is a string; a program's exit is a number, or null after a signal.
    const settings = { cwd, env, timeout, encoding, maxBuffer: MAX_BUFFER, windowsHide: true, shell };
    const child = execFile(file, args, settings, (error, stdout, stderr) => {
      if (error?.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") reject(overflow(file));
      else if (typeof error?.code === "string") reject(startError(file, options, error));
      else resolve({ code: error === null ? 0 : (error.code ?? -1), stdout, stderr, timedOut: child.killed });
    });
    // stdio stays execFile's default, a pipe for each of the three: `stdin` is null only if that changes.
    if (child.stdin === null) throw new Error(`execFile gave ${file} no standard input to write to`);
    // The program may exit before reading its input; that is not an error here.
    child.stdin.on("error", () => undefined).end(options.input ?? "");
  });
}

/** A program that `run` or `runSync` stopped past the cap. */
const overflow = (file: string): CliError =>
  new CliError(`${file} was stopped: it wrote more than ${MAX_BUFFER} bytes on one output stream`);

/** Node reports a missing working folder like a missing program: ENOENT. */
function startError(file: string, options: RunOptions, error: Error): Error {
  if (errnoCode(error) !== "ENOENT") return error;
  if (options.cwd !== undefined && !existsSync(options.cwd))
    return new CliError(`the working folder is missing: ${options.cwd}`);
  return new CliError(`program not found: ${file}`);
}

export const errnoCode = (error: Error | undefined): unknown =>
  error !== undefined && "code" in error ? error.code : undefined;
