// Runs the cases of `evals/` with `claude plugin eval`, on a copy of the plugin, and passes on the options that it is
// given:
// `pnpm evals --case lane-first --runs 1`.

import { mustGitNames } from "../base/git.ts";
import { spawnSync } from "../base/programs.ts";
import { copyFileSync, cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { childEnvironment, runFolder, withGitBash } from "./evals-folder.ts";

const plugin = resolve(import.meta.dirname, "..");

const env = withGitBash(process.env, plugin);
if (env === null)
  console.error("honsha: the bash of Git for Windows was not found, and the cases' fixtures need a bash to start");

/**
 * Leaves out what git ignores: with `node_modules` the paths of a case grow past what Windows takes, and it does not
 * start (`ENAMETOOLONG`). The copy is inside the plugin's folder because the eval runs only in a folder that the person
 * trusted.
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

const given = process.argv.slice(2);
const results = join(plugin, "evals", "results");
// Only the last run's report is kept.
rmSync(results, { recursive: true, force: true });
const copy = copyOfPlugin();
const temporary = runFolder(tmpdir());

const result = spawnSync(
  "claude",
  ["plugin", "eval", ".", "--scaffold", "--allow-tools", "Write", "Edit", "--no-publish", ...given],
  { cwd: copy, env: childEnvironment(env ?? process.env, temporary), stdio: "inherit" },
);
if (result.error) console.error(`honsha: claude did not start: ${result.error.message}`);

// The eval writes its report beside the cases, and so in the copy.
if (existsSync(join(copy, "evals", "results"))) {
  cpSync(join(copy, "evals", "results"), results, { recursive: true });
  console.log(`honsha: the report is in ${results}`);
}
remove(copy);
// A run that failed leaves its sandbox behind, and `--keep-temp` asks to keep them all.
if (given.includes("--keep-temp")) console.log(`honsha: the sandboxes are kept in ${temporary}`);
else remove(temporary);
process.exitCode = result.status ?? 1;
