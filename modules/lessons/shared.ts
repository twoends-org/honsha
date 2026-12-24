// `honsha lesson share`: the folders of lessons that every project on this machine reads. The person names them, as one
// that they keep in a repository of their own or that a team shares. Where they are is a fact of one machine, and so it
// is kept in the plugin's folder of the person's home, and never in a project's profile, which is committed.

import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { isAbsolute, join, normalize, parse, relative, resolve } from "node:path";
import { isFolder } from "../../base/files.ts";
import { git } from "../../base/git.ts";
import { parseObject, shownKey } from "../../base/json.ts";
import { findProjectRoot, homeFolder, PLUGIN_ROOT } from "../../base/paths.ts";
import type { Log } from "../../base/project.ts";
import { isWithin } from "../../base/worktrees.ts";
import { LESSONS_FOLDER } from "./lessons.ts";

/** The file of the plugin's folder in the person's home that names the shared folders. */
export const SHARED_FILE = "shared-lessons.json";

const shown = (path: string): string => path.replaceAll("\\", "/");

/**
 * Whether a path names one place from wherever it is read. On Windows a path that names no drive is absolute, and is
 * still read from the drive of where a command runs.
 */
const isWhole = (path: string): boolean =>
  isAbsolute(path) && parse(normalize(path)).root === parse(resolve(path)).root;

/** Reads the file's text: one JSON object that holds `folders`, a list of whole paths, and nothing else. */
export function parseShared(text: string): string[] {
  const { folders, ...more } = parseObject(text, SHARED_FILE, "with the shared `folders`");
  const [other] = Object.keys(more);
  if (other !== undefined) throw new Error(`${SHARED_FILE} holds ${shownKey(other)}, and it holds \`folders\` alone`);
  if (!Array.isArray(folders) || !folders.every((each) => typeof each === "string" && isWhole(each)))
    throw new Error(`${SHARED_FILE}: \`folders\` must be a list of the whole paths of folders`);
  return folders as string[];
}

/**
 * Whether a folder that the file names is there. The path was written as where it leads: a link put on it since, as by
 * a pull of the repository that holds it, leads elsewhere, and is not followed.
 */
const isThere = (folder: string): boolean =>
  isFolder(folder) && relative(realpathSync.native(folder), resolve(folder)) === "";

/** The folders that a home names, or none where it holds no such file. */
function readShared(home: string): string[] {
  const file = join(home, SHARED_FILE);
  return existsSync(file) ? parseShared(readFileSync(file, "utf8")) : [];
}

/**
 * The shared folders that are there. A file that cannot be read names none here, and neither does a machine that can
 * name no home: what is wrong is `honsha doctor`'s to say, and no change stops for it.
 */
export function sharedFolders(home?: string): string[] {
  try {
    return readShared(home ?? homeFolder()).filter(isThere);
  } catch {
    return [];
  }
}

const whereTo = (path: string): string => (isFolder(path) ? realpathSync.native(path) : resolve(path));

/** Whether two paths lead to one folder, by a link or a short name too. One that is not there is compared as written. */
const isSame = (one: string, other: string): boolean => relative(whereTo(one), whereTo(other)) === "";

/**
 * The folder of git that every worktree of a repository shares, as where its path leads, and the folder's place inside
 * the repository; null where git reads no repository there.
 */
function placeInRepository(folder: string): { common: string; prefix: string } | null {
  const answer = isFolder(folder) ? git(folder, "rev-parse", "--git-common-dir", "--show-prefix") : null;
  if (answer === null) return null;
  // From the main folder git names the common one from where it runs, and from a worktree by its whole path; the two
  // may also lead to one folder through a link or a short name.
  const [common = "", prefix = ""] = answer.split(/\r?\n/);
  return { common: realpathSync.native(resolve(folder, common)), prefix };
}

/**
 * Where a project's own repository holds shared folders, each from the project's root and with a `/` at its end: empty
 * where the folder is the root itself.
 * Every worktree of the repository holds it, whichever of them the machine names. A clone is another repository.
 */
export function sharedHere(root: string): string[] {
  const folders = sharedFolders();
  const here = folders.length === 0 ? null : placeInRepository(root);
  if (here === null) return [];
  return folders.flatMap((folder) => {
    const there = placeInRepository(folder);
    if (there === null || relative(here.common, there.common) !== "" || !there.prefix.startsWith(here.prefix))
      return [];
    return [there.prefix.slice(here.prefix.length)];
  });
}

/** A folder's place from the project's root, in the form of `sharedHere`: empty where git reads none. */
export function placeWithin(root: string, folder: string): string {
  const [here, there] = [placeInRepository(root), placeInRepository(folder)];
  return here !== null && there?.prefix.startsWith(here.prefix) === true ? there.prefix.slice(here.prefix.length) : "";
}

/** The lines of `honsha doctor` on what the file names and is not there, or on what is wrong with the file. */
export function sharedProblems(home: string): string[] {
  const file = shown(join(home, SHARED_FILE));
  try {
    return readShared(home)
      .filter((folder) => !isThere(folder))
      .map(
        (folder) =>
          `missing  shared lessons: ${file} names ${shown(folder)}, and no folder is there, or a link leads elsewhere. \`honsha lesson unshare <folder>\` takes it out`,
      );
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    return [
      `wrong    ${why} (${file}). The person deletes it, and \`honsha lesson share <folder>\` names each folder again`,
    ];
  }
}

function writeShared(home: string, folders: string[]): void {
  mkdirSync(home, { recursive: true });
  writeFileSync(join(home, SHARED_FILE), `${JSON.stringify({ folders }, null, 2)}\n`);
}

function logShared(home: string, log: Log): void {
  const folders = readShared(home);
  if (folders.length === 0) log("No folder of lessons is shared on this machine.");
  for (const folder of folders) log(`${isThere(folder) ? "ok     " : "missing"}  ${shown(folder)}`);
}

/** A folder as a person gives it, from where the command runs, which is not where the paths of the file are read. */
function givenFolder(from: string, given: string): string {
  // The folder is said in lines that a session reads: a name that holds a line break would write lines of its own.
  if (given.trim() === "" || /\p{Cc}/u.test(given))
    throw new Error("it takes a folder, whose path holds no line break and no other control character");
  return resolve(from, given);
}

/** With a folder, has every project on this machine read its lessons. Alone, names the folders that are shared. */
export function share(from: string, given: string | undefined, log: Log, home = homeFolder()): void {
  if (given === undefined) return logShared(home, log);
  const folder = givenFolder(from, given);
  if (!isFolder(folder)) throw new Error(`${shown(folder)} is no folder: what is shared is a folder that is there`);
  // What the plugin keeps in the home, its lessons of the machine among it, every project reads already.
  if (isFolder(home) && isWithin(realpathSync.native(folder), realpathSync.native(home)))
    throw new Error(`${shown(folder)} is in the plugin's own folder on this machine: every project reads it already`);
  if (isWithin(realpathSync.native(folder), realpathSync.native(PLUGIN_ROOT)))
    throw new Error(
      `${shown(folder)} is inside the plugin, ${shown(PLUGIN_ROOT)}: what is shared is a folder of yours`,
    );
  // The project would read each of its own lessons twice.
  const project = findProjectRoot(folder);
  if (project !== null && isSame(folder, join(project, LESSONS_FOLDER)))
    throw new Error(
      `${shown(folder)} is where a project keeps its own lessons: what is shared is a folder beside them`,
    );
  const folders = readShared(home);
  if (!folders.some((each) => isSame(each, folder))) writeShared(home, [...folders, realpathSync.native(folder)]);
  logShared(home, log);
}

/** Has no project read a folder's lessons any longer. The folder stays as it is. */
export function unshare(from: string, given: string, log: Log, home = homeFolder()): void {
  const folder = givenFolder(from, given);
  const folders = readShared(home);
  const left = folders.filter((each) => !isSame(each, folder));
  if (left.length === folders.length) throw new Error(`${shown(folder)} is not shared on this machine`);
  writeShared(home, left);
  logShared(home, log);
}
