// The temporary folder of one run of `pnpm evals`, and the environment that names it to `claude plugin eval`. It is a
// module of its own so that a test can import it: `dev/evals.ts` starts `claude` as it loads. It belongs to the work on
// the plugin: no project that uses the plugin runs it.

import { mkdtempSync } from "node:fs";
import { join } from "node:path";

/**
 * The names of the temporary folder in an environment. Node.js and the shells read `TMPDIR` on Linux and macOS, and
 * `TEMP` and `TMP` on Windows, where the bash of Git maps `/tmp` to `TEMP` too.
 */
const TEMPORARY = ["TMPDIR", "TEMP", "TMP"];

/**
 * Makes a folder new for one run, in the folder given: the system's temporary folder. `claude plugin eval` makes each
 * sandbox in the temporary folder of its own process, and no option of it names another; a folder that the run made is
 * the run's own, so it can be removed whole, and no sandbox of a run that goes on elsewhere is in it.
 */
export function runFolder(parent: string): string {
  return mkdtempSync(join(parent, "honsha-evals-"));
}

/**
 * The environment given, with the run's folder as the temporary folder under each of its three names. Windows reads a
 * name in any case as the same, and a second one under another case would not replace it: those are taken away.
 */
export function childEnvironment(environment: NodeJS.ProcessEnv, folder: string): NodeJS.ProcessEnv {
  const kept = Object.entries(environment).filter(([key]) => !TEMPORARY.includes(key.toUpperCase()));
  return { ...Object.fromEntries(kept), ...Object.fromEntries(TEMPORARY.map((name) => [name, folder])) };
}
