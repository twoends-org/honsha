// `honsha hub`: where the hub is on this machine. With a folder it names that folder as the hub, for every project on
// the machine, and alone it says which folder is. What it writes is kept in the plugin's folder of the person's home.

import { realpathSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { HUB_FILE, isFolder, readHub, writeHub } from "../lib/hub.ts";
import { findProjectRoot, homeFolder, PLUGIN_ROOT } from "../lib/paths.ts";
import type { Log } from "../lib/project.ts";

function shown(path: string): string {
  return path.replaceAll("\\", "/");
}

/** The hub of this machine in one line, as `honsha hub` and `honsha doctor` say it. */
export function hubLine(home: string): string {
  const folder = readHub(home);
  if (folder === null) {
    return "off      the hub: no folder of this machine is named as it. `honsha hub <folder>` names one";
  }
  const file = shown(join(home, HUB_FILE));
  return isFolder(folder)
    ? `ok       the hub of this machine is ${shown(folder)}, by ${file}`
    : `missing  the hub: ${file} names ${shown(folder)}, and no folder is there. \`honsha hub <folder>\` names another`;
}

export function hub(log: Log, home = homeFolder()): void {
  log(hubLine(home));
}

/** Names a folder as the hub. `from` is where the command runs, from which a path that is not whole is read. */
export function hubSet(from: string, given: string, log: Log, home = homeFolder()): void {
  if (given.trim() === "") throw new Error("hub takes the hub's folder after it");
  // The folder is said in lines that a session reads: a name that holds a line break would write lines of its own.
  if (/\p{Cc}/u.test(given)) {
    throw new Error("the hub is a folder whose path holds no line break and no other control character");
  }
  const folder = resolve(from, given);
  if (!isFolder(folder)) throw new Error(`${shown(folder)} is no folder: the hub is a folder that is there`);
  // The plugin keeps the machine's lessons there under the name that a hub's have: the two would be one store. The
  // two paths may name one folder in two ways, so compare what they lead to.
  if (isFolder(home) && relative(realpathSync.native(home), realpathSync.native(folder)) === "") {
    throw new Error(`${shown(folder)} is the plugin's own folder on this machine, and the hub is another`);
  }
  // What is the hub's is the person's own: inside the plugin or inside a project it would lie in that one's
  // repository. A project is found as everywhere, in the repository or worktree that holds the folder: a worktree of
  // a branch without a profile is none, though it shares a project's repository, and neither is a repository nested
  // in a project's folder. A folder that holds a profile of its own is taken, since the hub works with the plugin as a
  // project.
  const real = realpathSync.native(folder);
  const fromPlugin = relative(realpathSync.native(PLUGIN_ROOT), real);
  if (fromPlugin !== ".." && !fromPlugin.startsWith(`..${sep}`) && !isAbsolute(fromPlugin)) {
    throw new Error(`${shown(folder)} is inside the plugin, ${shown(PLUGIN_ROOT)}: the hub is a folder of its own`);
  }
  const project = findProjectRoot(dirname(real));
  if (project !== null) {
    throw new Error(`${shown(folder)} is inside the project of ${shown(project)}: the hub is a folder of its own`);
  }
  writeHub(home, folder);
  log(hubLine(home));
}
