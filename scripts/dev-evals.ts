// `pnpm evals`: runs the cases of `evals/` with `claude plugin eval`, from the plugin's folder whatever the caller's,
// and passes on what it is given (`pnpm evals --case lane-first --runs 1`). It belongs to the work on the plugin: no
// project that uses the plugin runs it.

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { delimiter, join, resolve } from "node:path";

const plugin = resolve(import.meta.dirname, "..");

/**
 * The folder of the bash that comes with Git for Windows, or null where it is not found. A case's fixture is a bash
 * script, and the `bash` that Windows finds first is WSL's launcher, which starts nothing where no distribution has one.
 */
function gitBashFolder(): string | null {
  const asked = spawnSync("git", ["--exec-path"], { encoding: "utf8" });
  if (asked.status !== 0) return null;
  // Git says `<its folder>/mingw64/libexec/git-core`, and its bash is in `<its folder>/usr/bin`.
  const folder = join(resolve(asked.stdout.trim(), "..", "..", ".."), "usr", "bin");
  return existsSync(join(folder, "bash.exe")) ? folder : null;
}

const env = { ...process.env };
if (process.platform === "win32") {
  const bash = gitBashFolder();
  // Windows names the variable `Path`, and a second one under another case would not replace it.
  const path = Object.keys(env).find((key) => key.toLowerCase() === "path") ?? "PATH";
  if (bash !== null) env[path] = `${bash}${delimiter}${env[path] ?? ""}`;
}

const result = spawnSync(
  "claude",
  ["plugin", "eval", ".", "--scaffold", "--allow-tools", "Write", "Edit", "--no-publish", ...process.argv.slice(2)],
  { cwd: plugin, env, stdio: "inherit" },
);
if (result.error) console.error(`honsha: claude did not start: ${result.error.message}`);
process.exitCode = result.status ?? 1;
