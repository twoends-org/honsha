// `pnpm evals`: runs the cases of `evals/` with `claude plugin eval`, whatever the caller's folder, and passes on what
// it is given (`pnpm evals --case lane-first --runs 1`). The cases run on a copy of the plugin without what git
// ignores, and with a temporary folder of the run's own, where `claude plugin eval` makes its sandboxes. It cleans up
// after itself: the report of the run before is removed as it starts, and the copy and the run's temporary folder as
// it ends. It ends with the run's record, one line that names the commit and the result, which it also writes beside
// the report. It belongs to the work on the plugin: no project that uses the plugin runs it.

import { git, mustGit, mustGitNames } from "../base/git.ts";
import { spawnSync } from "../base/programs.ts";
import { copyFileSync, cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { childEnvironment, runFolder } from "./evals-folder.ts";
import { isRecord, recordOfRun } from "./evals-record.ts";

const plugin = resolve(import.meta.dirname, "..");

/**
 * The folder of the bash that comes with Git for Windows, or null where it is not found. A case's fixture is a bash
 * script, and the `bash` that Windows finds first may be another, which does not run it.
 */
function gitBashFolder(): string | null {
  const asked = git(plugin, "--exec-path");
  if (asked === null) return null;
  // Git says `<its folder>/ucrt64/libexec/git-core`, or `mingw64` in an older one, and its bash is in `<its folder>/usr/bin`.
  const folder = join(resolve(asked, "..", "..", ".."), "usr", "bin");
  return existsSync(join(folder, "bash.exe")) ? folder : null;
}

const env = { ...process.env };
if (process.platform === "win32") {
  const bash = gitBashFolder();
  // Windows names the variable `Path`, and a second one under another case would not replace it.
  const path = Object.keys(env).find((key) => key.toLowerCase() === "path") ?? "PATH";
  if (bash !== null) env[path] = `${bash}${delimiter}${env[path] ?? ""}`;
  else console.error("honsha: the bash of Git for Windows was not found, and the cases' fixtures need a bash to start");
}

/**
 * The folder that the cases run on: the plugin as it is in the working folder, without what git ignores. With the
 * packages of `node_modules` beside the plugin, the paths of a case grow past what Windows takes, and the case does
 * not start (`ENAMETOOLONG`). It is inside the plugin's folder, which git ignores there: the eval runs only on a folder that
 * the person trusted, and it takes this one with the folder that holds it.
 */
function copyOfPlugin(): string {
  const copy = join(plugin, ".evals-plugin");
  rmSync(copy, { recursive: true, force: true, maxRetries: 3 });
  for (const file of mustGitNames(plugin, "ls-files", "--cached", "--others", "--exclude-standard")) {
    // A file that was deleted and not yet committed is still listed.
    if (!existsSync(join(plugin, file))) continue;
    mkdirSync(dirname(join(copy, file)), { recursive: true });
    copyFileSync(join(plugin, file), join(copy, file));
  }
  return copy;
}

function remove(folder: string): void {
  try {
    rmSync(folder, { recursive: true, force: true, maxRetries: 3 });
  } catch (cause) {
    console.error(`honsha: could not remove ${folder}: ${(cause as Error).message}`);
  }
}

/** What git answers in the plugin's folder, for the run's record. */
const gitSays = (...args: string[]): string => mustGit(plugin, ...args);

const given = process.argv.slice(2);
const results = join(plugin, "evals", "results");
// What the cases run on, read before the run writes anything: the record names it.
const commit = gitSays("rev-parse", "--short=12", "HEAD");
const changed = gitSays("status", "--porcelain") !== "";
// Only the last run's report is kept.
rmSync(results, { recursive: true, force: true });
const copy = copyOfPlugin();
// The sandboxes of `claude plugin eval` go in the temporary folder of its process, the system's shared one unless it is
// told another: two runs from two worktrees would then share it, and one could not tell its own sandboxes from the
// other's. A folder made for this run holds this run's alone.
const temporary = runFolder(tmpdir());

const result = spawnSync(
  "claude",
  ["plugin", "eval", ".", "--scaffold", "--allow-tools", "Write", "Edit", "--no-publish", ...given],
  { cwd: copy, env: childEnvironment(env, temporary), stdio: "inherit" },
);
if (result.error) console.error(`honsha: claude did not start: ${result.error.message}`);

// The report is written beside the cases that ran, in the copy: it is kept where the plugin is.
if (existsSync(join(copy, "evals", "results"))) {
  cpSync(join(copy, "evals", "results"), results, { recursive: true });
  console.log(`honsha: the report is in ${results}`);
}
remove(copy);
// A run that failed leaves its sandbox behind, in the run's own folder: the folder goes whole, and nothing else of the
// temporary folder is touched. `--keep-temp` asks for the sandboxes, so it keeps them.
if (given.includes("--keep-temp")) console.log(`honsha: the sandboxes are kept in ${temporary}`);
else remove(temporary);
// Last, so that it is the line that the run ends with. A run with no record did not end well, whatever `claude` said.
const record = recordOfRun(results, commit, changed);
console.log(record);
if (existsSync(results)) writeFileSync(join(results, "record.txt"), `${record}\n`);
process.exitCode = isRecord(record) ? (result.status ?? 1) : result.status || 1;
