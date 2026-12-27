// Starts a script of the plugin's: `node start.mjs cli doctor`, `node start.mjs hook-edit`. An older Node.js cannot
// read the scripts, which are TypeScript: this file is plain JavaScript in the syntax of years ago, and imports nothing
// of the plugin's until it knows that the plugin can run.
// Where it cannot, the hooks with no message below let the session go on: they cannot read what they would refuse.

import { existsSync, lstatSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const MINIMUM = 26;

const script = process.argv[2];
const running = process.versions.node;

/** The same as in `paths.ts`, which this file cannot import: a symbolic link is no profile. */
function holdsProfile(folder) {
  try {
    return lstatSync(join(folder, "honsha.json")).isFile();
  } catch {
    return false;
  }
}

/**
 * As `findProjectRoot` does, from the folder that the platform gives a hook on its input: a profile above the top of
 * the repository is another's.
 */
function inProject() {
  let folder;
  try {
    folder = JSON.parse(readFileSync(0, "utf8")).cwd;
  } catch {
    return false;
  }
  if (typeof folder !== "string" || folder === "") return false;
  folder = resolve(folder);
  for (;;) {
    if (holdsProfile(folder)) return true;
    const parent = dirname(folder);
    if (parent === folder || existsSync(join(folder, ".git"))) return false;
    folder = parent;
  }
}

if (Number(running.split(".")[0]) >= MINIMUM) {
  // The script reads its own arguments from the third on, as when it is started by itself.
  process.argv.splice(2, 1);
  import("./" + script + ".ts");
} else if (script === "cli") {
  process.stderr.write("honsha: Node.js " + MINIMUM + " or later is needed, and this is " + running + ".\n");
  process.exitCode = 1;
} else if (inProject()) {
  const needs = "needs Node.js " + MINIMUM + " or later, and `node` here is " + running;
  if (script === "hook-start") {
    process.stdout.write(
      "# Honsha\n\nThis repository follows the Honsha workflow, and the plugin cannot run: it " +
        needs +
        ". Until it can, it refuses every edit of a file, and none of its commands works, nor any other guard of " +
        "the session's; the git hooks of the repository go on as they are. " +
        "Tell the person now, before anything else: a newer Node.js is theirs to install.\n",
    );
  } else if (script === "hook-edit") {
    process.stderr.write(
      "honsha: the plugin " +
        needs +
        ". It cannot say whether this edit is inside a piece of work, and so refuses it. " +
        "Tell the person: a newer Node.js is theirs to install.\n",
    );
    process.exitCode = 2;
  }
}
