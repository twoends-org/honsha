// `honsha lesson share`: the folders of lessons that the person has every project on this machine read. Where they are
// is a fact of one machine, so it is kept in the person's home, and never in a project's profile, which is committed.

import { existsSync, readFileSync, realpathSync } from "node:fs";
import { isAbsolute, join, normalize, parse, relative, resolve } from "node:path";
import { isFolder } from "../../base/files.ts";
import { git } from "../../base/git.ts";
import { parseObject, shownKey } from "../../base/json.ts";
import { findProjectRoot, homeFolder, PLUGIN_ROOT } from "../../base/paths.ts";
import type { Log } from "../../base/project.ts";
import { isWithin } from "../../base/worktrees.ts";
import { LESSONS_FOLDER } from "./lessons.ts";
import { rewrite } from "./rewrite.ts";
import { slashes } from "../../base/text.ts";

export const SHARED_FILE = "shared-lessons.json";

/**
 * On Windows `isAbsolute` takes a path that names no drive, which is still read from the drive of where a command runs.
 */
const isWhole = (path: string): boolean =>
  isAbsolute(path) && parse(normalize(path)).root === parse(resolve(path)).root;

export function parseShared(text: string): string[] {
  const { folders, ...more } = parseObject(text, SHARED_FILE, "with the shared `folders`");
  const [other] = Object.keys(more);
  if (other !== undefined) throw new Error(`${SHARED_FILE} holds ${shownKey(other)}, and it holds \`folders\` alone`);
  if (!Array.isArray(folders) || !folders.every((each) => typeof each === "string" && isWhole(each)))
    throw new Error(`${SHARED_FILE}: \`folders\` must be a list of the whole paths of folders`);
  return folders as string[];
}

/**
 * The file holds the path that a folder led to when it was shared: a link put in its place since, as by a pull, leads
 * elsewhere and is not followed.
 */
const isThere = (folder: string): boolean =>
  isFolder(folder) && relative(realpathSync.native(folder), resolve(folder)) === "";

function readShared(home: string): string[] {
  const file = join(home, SHARED_FILE);
  return existsSync(file) ? parseShared(readFileSync(file, "utf8")) : [];
}

/**
 * None where the file cannot be read or the machine can name no home: `honsha doctor` says what is wrong, and no change
 * stops for it.
 */
export function sharedFolders(home?: string): string[] {
  try {
    return readShared(home ?? homeFolder()).filter(isThere);
  } catch {
    return [];
  }
}

const whereTo = (path: string): string => (isFolder(path) ? realpathSync.native(path) : resolve(path));

/** Two paths may lead to one folder by a link or a short name. One that is not there is compared as written. */
const isSame = (one: string, other: string): boolean => relative(whereTo(one), whereTo(other)) === "";

/**
 * `common` is the folder of git that every worktree of the repository shares, and `prefix` the folder's place from the
 * top. Null where git reads no repository there.
 */
function placeInRepository(folder: string): { common: string; prefix: string } | null {
  const answer = isFolder(folder) ? git(folder, "rev-parse", "--git-common-dir", "--show-prefix") : null;
  if (answer === null) return null;
  // Git names the common folder from where it runs, but by its whole path from a worktree, and either may go through a
  // link or a short name.
  const [common = "", prefix = ""] = answer.split(/\r?\n/);
  return { common: realpathSync.native(resolve(folder, common)), prefix };
}

/**
 * The shared folders that this repository holds, whichever of its worktrees the machine names: each from the top with a
 * `/` at its end, or empty where it is the top itself. A clone is another repository.
 */
export function sharedHere(root: string): string[] {
  const folders = sharedFolders();
  const here = folders.length === 0 ? null : placeInRepository(root);
  if (here === null) return [];
  return folders.flatMap((folder) => {
    const there = placeInRepository(folder);
    return there === null || relative(here.common, there.common) !== "" ? [] : [there.prefix];
  });
}

/** In the form of `sharedHere`, and empty too where git reads no repository. */
export const placeFromTop = (folder: string): string => placeInRepository(folder)?.prefix ?? "";

export function sharedProblems(home: string): string[] {
  const file = slashes(join(home, SHARED_FILE));
  try {
    return readShared(home)
      .filter((folder) => !isThere(folder))
      .map(
        (folder) =>
          `missing  shared lessons: ${file} names ${slashes(folder)}, and no folder is there, or a link leads elsewhere. \`honsha lesson unshare <folder>\` takes it out`,
      );
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    return [
      `wrong    ${why} (${file}). The person deletes it, and \`honsha lesson share <folder>\` names each folder again`,
    ];
  }
}

function changeShared(home: string, change: (folders: string[]) => string[]): void {
  rewrite(join(home, SHARED_FILE), (held) => {
    const folders = change(held === null ? [] : parseShared(held));
    return `${JSON.stringify({ folders }, null, 2)}\n`;
  });
}

function logShared(home: string, log: Log): void {
  const folders = readShared(home);
  if (folders.length === 0) log("No folder of lessons is shared on this machine.");
  for (const folder of folders) log(`${isThere(folder) ? "ok     " : "missing"}  ${slashes(folder)}`);
}

function givenFolder(from: string, given: string): string {
  // The folder is said in lines that a session reads: a name that holds a line break would write lines of its own.
  if (given.trim() === "" || /\p{Cc}/u.test(given))
    throw new Error("it takes a folder, whose path holds no line break and no other control character");
  return resolve(from, given);
}

export function share(from: string, given: string | undefined, log: Log, home = homeFolder()): void {
  if (given === undefined) return logShared(home, log);
  const folder = givenFolder(from, given);
  if (!isFolder(folder)) throw new Error(`${slashes(folder)} is no folder: what is shared is a folder that is there`);
  if (isFolder(home) && isWithin(realpathSync.native(folder), realpathSync.native(home)))
    throw new Error(`${slashes(folder)} is in the plugin's own folder on this machine: every project reads it already`);
  if (isWithin(realpathSync.native(folder), realpathSync.native(PLUGIN_ROOT)))
    throw new Error(
      `${slashes(folder)} is inside the plugin, ${slashes(PLUGIN_ROOT)}: what is shared is a folder of yours`,
    );
  // The project would read each of its own lessons twice.
  const project = findProjectRoot(folder);
  if (project !== null && isSame(folder, join(project, LESSONS_FOLDER)))
    throw new Error(
      `${slashes(folder)} is where a project keeps its own lessons: what is shared is a folder beside them`,
    );
  changeShared(home, (folders) =>
    folders.some((each) => isSame(each, folder)) ? folders : [...folders, realpathSync.native(folder)],
  );
  logShared(home, log);
}

export function unshare(from: string, given: string, log: Log, home = homeFolder()): void {
  const folder = givenFolder(from, given);
  if (!readShared(home).some((each) => isSame(each, folder)))
    throw new Error(`${slashes(folder)} is not shared on this machine`);
  changeShared(home, (folders) => folders.filter((each) => !isSame(each, folder)));
  logShared(home, log);
}
