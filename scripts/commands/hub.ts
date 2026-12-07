// `honsha hub`: where the hub is on this machine. With a folder it names that folder as the hub, for every project on
// the machine, and alone it says which folder is. What it writes is kept in the plugin's folder of the person's home.

import { realpathSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { HUB_FILE, isFolder, readHub, writeHub } from "../lib/hub.ts";
import { homeFolder } from "../lib/paths.ts";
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
  writeHub(home, folder);
  log(hubLine(home));
}
