// Starts a script of the plugin's: `node start.mjs cli doctor`, `node start.mjs hook-edit`. The hooks and the two
// launchers start through it. The scripts are TypeScript, which an older Node.js cannot read at all: it would end each
// of them in an error of its own, at every action of a session and in every repository. This file is the one that such
// a Node.js can read, so it is plain JavaScript, in the syntax of years ago, and it imports nothing of the plugin's
// until it knows that the plugin can run.
//
// On a Node.js that is too old the command says which one it needs. A hook says nothing outside a project that has
// joined. In one, the session is told at its start, and every edit is refused: no hook can say whether an edit is
// inside a piece of work. The other hooks let the session go on, for what they would refuse they cannot read.

import { existsSync, lstatSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const MINIMUM = 26;

const script = process.argv[2];
const running = process.versions.node;

/** Whether a folder holds a profile, as the plugin takes one: a file of that name, and no symbolic link to one. */
function holdsProfile(folder) {
  try {
    return lstatSync(join(folder, "honsha.json")).isFile();
  } catch {
    return false;
  }
}

/**
 * Whether the folder of the session, which the platform gives a hook on its input, is in a project that has joined: a
 * profile above the top of the repository that holds the folder is another's, as `findProjectRoot` takes it.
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
