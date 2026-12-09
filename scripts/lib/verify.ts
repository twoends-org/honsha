// Runs the commands that check a project, in order, and stops at the first that fails. What they print goes to a file
// in the repository's git folder, never committed: a command that passes costs the session one line, and one that
// fails shows only its last lines.

import { closeSync, mkdirSync, openSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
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

/** The commands are the system shell's: one that must behave alike on every host belongs in a script of the project. */
export function runVerify(root: string, commands: string[], log: Log): VerifyRun {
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

  const run: VerifyRun = { passed: true, results: [], logFile };
  for (const command of commands) {
    const before = statSync(logFile).size;
    const output = openSync(logFile, "a");
    const started = Date.now();
    // A command of the profile is the project's own: it runs as the host's shell would run it.
    const result = spawnSync(command, {
      cwd: root,
      shell: true,
      stdio: ["ignore", output, output],
      env: hostEnvironment(),
    });
    closeSync(output);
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
