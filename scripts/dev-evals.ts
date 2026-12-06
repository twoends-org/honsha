// `pnpm evals`: runs the cases of `evals/` with `claude plugin eval`, from the plugin's folder whatever the caller's,
// and passes on what it is given (`pnpm evals --case lane-first --runs 1`). It cleans up after itself: the report of
// the run before is removed as it starts, and what its own failed runs left in the temporary folder as it ends. It
// belongs to the work on the plugin: no project that uses the plugin runs it.

import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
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
  else console.error("honsha: the bash of Git for Windows was not found, and the cases' fixtures need a bash to start");
}

/** The folders that runs of `claude plugin eval` have in the system's temporary folder, by name. */
function sandboxes(): string[] {
  return readdirSync(tmpdir()).filter((name) => name.startsWith("claude-eval-"));
}

const given = process.argv.slice(2);
// Only the last run's report is kept.
rmSync(join(plugin, "evals", "results"), { recursive: true, force: true });
const before = new Set(sandboxes());

const result = spawnSync(
  "claude",
  ["plugin", "eval", ".", "--scaffold", "--allow-tools", "Write", "Edit", "--no-publish", ...given],
  { cwd: plugin, env, stdio: "inherit" },
);
if (result.error) console.error(`honsha: claude did not start: ${result.error.message}`);

// A run that failed leaves its sandbox behind. Those of this run are removed, and no other: one that was there
// before may be a run that is going on elsewhere. `--keep-temp` asks for them, so it keeps them.
if (!given.includes("--keep-temp")) {
  for (const name of sandboxes().filter((each) => !before.has(each))) {
    try {
      rmSync(join(tmpdir(), name), { recursive: true, force: true, maxRetries: 3 });
    } catch (cause) {
      console.error(`honsha: could not remove ${join(tmpdir(), name)}: ${(cause as Error).message}`);
    }
  }
}
process.exitCode = result.status ?? 1;
