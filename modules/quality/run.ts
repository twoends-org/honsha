// Runs the commands that check a project, in order, and stops at the first that fails. What they print goes to a file
// in the repository's git folder, never committed: a command that passes costs the session one line, and one that
// fails shows only its last lines.
import { appendFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { NO_SHELL, runInShell, shellOn } from "../../base/commands.ts";
import { git } from "../../base/git.ts";
import { stateFolder } from "../../base/project.ts";

const SHOWN_LINES = 40;

interface VerifyRun {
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

/** What is said where the profile names no check. */
export const NO_COMMAND =
  "no command that checks the project is set, so no change can be reviewed or end: ask the person " +
  "which commands check the project, a build or a lint where it has no tests, and add them to `verify` in " +
  "honsha.json, as a change like any other";

/** `shell` is another than the host's in the tests alone. */
export function runVerify(root: string, commands: string[], log: Log, shell?: string | null): VerifyRun {
  if (commands.length === 0) throw new Error(NO_COMMAND);
  const folder = stateFolder(root);
  mkdirSync(folder, { recursive: true });
  const logFile = join(folder, "verify.log");
  // What the log is a run of, for a reader who was not there: a reviewer, or the person on another day.
  const commit = git(root, "rev-parse", "HEAD") ?? "no commit";
  const changed = (git(root, "status", "--porcelain") ?? "") === "" ? "" : ", with changes that are not committed";
  writeFileSync(logFile, `honsha verify, on ${commit}${changed}\n`);

  const program = shell === undefined ? shellOn(root) : shell;
  if (program === null) {
    throw new Error(
      `the commands of \`verify\` run in \`sh\` on every machine, and on Windows it is the one that comes with Git for Windows: ${NO_SHELL}`,
    );
  }
  const run: VerifyRun = { passed: true, results: [], logFile };
  for (const command of commands) {
    const before = statSync(logFile).size;
    const started = Date.now();
    const ended = runInShell(root, command, logFile, { shell: program });
    // A shell that did not start wrote nothing: the log says why, and the lines that it shows below show that.
    if (ended.status === null && !ended.started) appendFileSync(logFile, `${ended.why}\n`);
    const passed = ended.status === 0;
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
