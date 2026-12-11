// Runs the commands that check a project, in order, and stops at the first that fails. What they print goes to a file
// in the repository's git folder, never committed: a command that passes costs the session one line, and one that
// fails shows only its last lines.

import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve, win32 } from "node:path";
import { git } from "./git.ts";
import { hostEnvironment, spawnSync } from "./programs.ts";

const SHOWN_LINES = 40;

export interface VerifyRun {
  passed: boolean;
  /** One entry for each command that ran. */
  results: { command: string; passed: boolean }[];
  logFile: string;
}

type Log = (line: string) => void;

function lastLines(text: string): string[] {
  const lines = text.trimEnd().split(/\r?\n/);
  return lines.length > SHOWN_LINES
    ? [`(the last ${SHOWN_LINES} lines of ${lines.length})`, ...lines.slice(-SHOWN_LINES)]
    : lines;
}

/**
 * The `sh` that comes with git on Windows, which has none of its own, or null where there is none. Git says where it
 * keeps its own programs, `<its folder>/mingw64/libexec/git-core`: the `sh` of `bin` sets up what the one of
 * `usr/bin` runs, so it comes first.
 */
export function shellBeside(gitPrograms: string, exists: (path: string) => boolean = existsSync): string | null {
  // The paths are of Windows, read as such on whatever system this runs.
  const folder = win32.resolve(gitPrograms, "..", "..", "..");
  const places = [win32.join(folder, "bin", "sh.exe"), win32.join(folder, "usr", "bin", "sh.exe")];
  return places.find((path) => exists(path)) ?? null;
}

/**
 * The command reaches `sh` in this variable, and `sh` reads it from there. As an argument it would not arrive as it
 * is written: on Windows two backslashes in a row come out as one, and a command of one word has its `*` filled in
 * before `sh` sees it.
 */
const COMMAND = "HONSHA_VERIFY_COMMAND";

/**
 * The log reaches `sh` in this variable, and `sh` itself adds to the file. A file that this process opened for it
 * would not do: on Windows what `sh` and its own tools write to such a file is lost, and only what other programs
 * write is kept.
 */
const LOG = "HONSHA_VERIFY_LOG";

const SCRIPT = `exec >>"$${LOG}" 2>&1; eval "$${COMMAND}"`;

/**
 * The shell of the commands: `sh` on every host, so that a command of the profile, written once, holds alike on each
 * machine that runs it, and is the shell that a session tries it in.
 */
function shellOn(root: string): string {
  if (process.platform !== "win32") return "sh";
  const programs = git(root, "--exec-path");
  const found = programs === null ? null : shellBeside(programs);
  if (found === null) {
    throw new Error(
      "the commands of `verify` run in `sh` on every machine, and on Windows it is the one that comes with Git for " +
        "Windows: none was found beside git. Tell the person, who installs it",
    );
  }
  return found;
}

/** `shell` is another than the host's in the tests alone. */
export function runVerify(root: string, commands: string[], log: Log, shell?: string): VerifyRun {
  if (commands.length === 0) {
    throw new Error("no command that checks the project is set: add them to `verify` in honsha.json");
  }
  const folder = git(root, "rev-parse", "--git-path", "honsha");
  if (folder === null) throw new Error(`${root} is not a git repository`);
  mkdirSync(resolve(root, folder), { recursive: true });
  const logFile = join(resolve(root, folder), "verify.log");
  // What the log is a run of, for a reader who was not there: a reviewer, or the person on another day.
  const commit = git(root, "rev-parse", "HEAD") ?? "no commit";
  const changed = (git(root, "status", "--porcelain") ?? "") === "" ? "" : ", with changes that are not committed";
  writeFileSync(logFile, `honsha verify, on ${commit}${changed}\n`);

  const program = shell ?? shellOn(root);
  const run: VerifyRun = { passed: true, results: [], logFile };
  for (const command of commands) {
    const before = statSync(logFile).size;
    const started = Date.now();
    // A command of the profile is the project's own: it runs with the host's environment, as `sh` reads it.
    const result = spawnSync(program, ["-c", SCRIPT], {
      cwd: root,
      stdio: "ignore",
      env: { ...hostEnvironment(), [COMMAND]: command, [LOG]: logFile },
    });
    // A shell that did not start wrote nothing: the log says why, and the lines that it shows below show that.
    if (result.error !== undefined) appendFileSync(logFile, `the shell did not start: ${result.error.message}\n`);
    const passed = result.status === 0;
    run.results.push({ command, passed });
    if (passed) {
      log(`passed   ${command} (${((Date.now() - started) / 1000).toFixed(1)}s)`);
      continue;
    }
    run.passed = false;
    log(`failed   ${command}`);
    for (const line of lastLines(readFileSync(logFile).subarray(before).toString("utf8"))) log(`  ${line}`);
    log(`All that it printed: ${logFile}`);
    break;
  }
  return run;
}
