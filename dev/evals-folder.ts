// The temporary folder and the bash that a run of `pnpm evals` gives to `claude plugin eval`. It is a module of its own
// so that a test can import it: `dev/evals.ts` starts `claude` as it loads.

import { existsSync, mkdtempSync } from "node:fs";
import { delimiter, join, resolve } from "node:path";
import { git } from "../base/git.ts";

/**
 * Node.js and the shells read `TMPDIR` on Linux and macOS, and `TEMP` and `TMP` on Windows, where the bash of Git maps
 * `/tmp` to `TEMP` too.
 */
const TEMPORARY = ["TMPDIR", "TEMP", "TMP"];

/**
 * `claude plugin eval` makes its sandboxes in the temporary folder of its process, and no option names another. With a
 * folder for each run, it can be removed whole and no sandbox of another run goes with it.
 */
export function runFolder(parent: string): string {
  return mkdtempSync(join(parent, "honsha-evals-"));
}

/**
 * Windows reads a name in any case as the same, and a second one in another case would not replace it: those are taken
 * out.
 */
export function childEnvironment(environment: NodeJS.ProcessEnv, folder: string): NodeJS.ProcessEnv {
  const kept = Object.entries(environment).filter(([key]) => !TEMPORARY.includes(key.toUpperCase()));
  return { ...Object.fromEntries(kept), ...Object.fromEntries(TEMPORARY.map((name) => [name, folder])) };
}

/**
 * Null where it is not found. A case's fixture is a bash script, and the `bash` that Windows finds first may be
 * another, which does not run it.
 */
function gitBashFolder(root: string): string | null {
  const asked = git(root, "--exec-path");
  if (asked === null) return null;
  // Git says `<its folder>/ucrt64/libexec/git-core`, or `mingw64` in an older one, and its bash is in `<its folder>/usr/bin`.
  const folder = join(resolve(asked, "..", "..", ".."), "usr", "bin");
  return existsSync(join(folder, "bash.exe")) ? folder : null;
}

/** Null where Windows has no bash of Git. Any other system keeps its own. */
export function withGitBash(environment: NodeJS.ProcessEnv, root: string): NodeJS.ProcessEnv | null {
  if (process.platform !== "win32") return { ...environment };
  const bash = gitBashFolder(root);
  if (bash === null) return null;
  // Windows names this one `Path`.
  const path = Object.keys(environment).find((key) => key.toLowerCase() === "path") ?? "PATH";
  return { ...environment, [path]: `${bash}${delimiter}${environment[path] ?? ""}` };
}
