// The hub of a machine: a folder for what the person's projects have in common. The plugin knows where it is by a file
// in its folder of the person's home, which `honsha hub` writes: the path is a fact of one machine, and so it is never
// in a project's profile, which is committed.

import { existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { isAbsolute, join, normalize, parse, relative, resolve } from "node:path";
import { git } from "./git.ts";
import { parseObject, shownKey } from "./json.ts";
import { homeFolder } from "./paths.ts";

/** The file of the plugin's folder in the person's home that says where the hub is. */
export const HUB_FILE = "hub.json";

/**
 * Whether a path names one place from wherever it is read. On Windows a path that names no drive is absolute, and is
 * still read from the drive of where a command runs.
 */
function isWhole(path: string): boolean {
  return isAbsolute(path) && parse(normalize(path)).root === parse(resolve(path)).root;
}

/** Reads the file's text: one JSON object that holds `folder`, the whole path of the hub, and nothing else. */
export function parseHub(text: string): string {
  const { folder, ...more } = parseObject(text, HUB_FILE, "with the hub's `folder`");
  const [other] = Object.keys(more);
  if (other !== undefined) throw new Error(`${HUB_FILE} holds ${shownKey(other)}, and it holds \`folder\` alone`);
  // A path that is not whole would name another folder with each place that a command runs in.
  if (typeof folder !== "string" || !isWhole(folder)) {
    throw new Error(`${HUB_FILE}: \`folder\` must be the whole path of a folder`);
  }
  return folder;
}

/** The folder that the file of this folder names as the hub, or null where the folder holds no such file. */
export function readHub(home: string): string | null {
  const file = join(home, HUB_FILE);
  if (!existsSync(file)) return null;
  try {
    return parseHub(readFileSync(file, "utf8"));
  } catch (error) {
    // The person did not write the file by hand, and is not left to mend it by hand.
    const why = error instanceof Error ? error.message : String(error);
    throw new Error(`${why}. \`honsha hub <folder>\` writes it anew`, { cause: error });
  }
}

/** Writes the file of this folder, which it makes where it is not there, over whatever the file held. */
export function writeHub(home: string, folder: string): void {
  mkdirSync(home, { recursive: true });
  writeFileSync(join(home, HUB_FILE), `${JSON.stringify({ folder }, null, 2)}\n`);
}

/**
 * The hub that this machine names, or null where it names none. A file that cannot be read names none here: what is
 * wrong with it is `honsha hub`'s and `honsha doctor`'s to say, and no work stops for it.
 */
export function hubHere(home?: string): string | null {
  try {
    // A machine that can name no home is one of those that name no hub.
    return readHub(home ?? homeFolder());
  } catch {
    return null;
  }
}

/**
 * Whether a folder is the hub's: the hub itself, or its place in another worktree of the hub's repository, which is
 * the same repository. A clone of the hub is another repository, and another folder of the repository that holds the
 * hub is another place in it.
 */
export function isOfHub(folder: string, hub: string): boolean {
  const here = placeInRepository(folder);
  const there = placeInRepository(hub);
  return here !== null && there !== null && here.prefix === there.prefix && relative(here.common, there.common) === "";
}

/**
 * The folder of git that every worktree of a repository shares, as where its path leads, and the folder's place inside
 * the repository; null where the folder is not there, or git reads no repository there.
 */
function placeInRepository(folder: string): { common: string; prefix: string } | null {
  if (!isFolder(folder)) return null;
  const answer = git(folder, "rev-parse", "--git-common-dir", "--show-prefix");
  if (answer === null) return null;
  // From the main folder git names the common one from where it runs, and from a worktree by its whole path; the two
  // may also lead to one folder through a link or a short name.
  const [common = "", prefix = ""] = answer.split(/\r?\n/);
  return { common: realpathSync.native(resolve(folder, common)), prefix };
}

/** Whether a path is a file that is there, or a link to one: a folder of that name is not. */
export function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/** Whether a path is a folder that is there, which a file, and a path that cannot be read, are not. */
export function isFolder(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}
