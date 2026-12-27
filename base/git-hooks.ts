// Places, finds and takes away the git hooks that the modules give a project. Git does not clone hooks, so every start
// of a session places the missing and the old ones again.
import { randomBytes } from "node:crypto";
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  renameSync,
  rmSync,
  type Stats,
  writeFileSync,
} from "node:fs";
import { join, relative, resolve } from "node:path";
import { git, gitValue } from "./git.ts";
import type { Module } from "./module.ts";
import type { Project } from "./project.ts";
import { allModules, modulesOffIn } from "./registry.ts";
import { slashes } from "./text.ts";

export interface GitHook {
  /** Git's name of its file, and what follows `honsha:` in the line by which the plugin knows it as its own. */
  name: string;
  /** What it is called: "the pre-push guard". */
  title: string;
  /** The file of its text, as an absolute path. */
  file: string;
}

export function hookTemplate(name: string): string {
  const hook = allModules()
    .flatMap(({ gitHooks }) => gitHooks ?? [])
    .find((each) => each.name === name);
  if (hook === undefined) throw new Error(`no module of the plugin gives a ${name} hook`);
  return hook.file;
}

export type HookState =
  | "placed"
  | "updated"
  /** None is there, and the folder refuses a new file: no hook runs. */
  | "unplaced"
  /** An old copy of the plugin's hook that cannot be renewed: it stays as it is. */
  | "old-held"
  | "current"
  /** The repository's own hook, which the plugin does not touch until the person chose. */
  | "foreign"
  /**
   * What cannot be read or moved (a right denied, a lock that another program holds), or is no file (a folder, a FIFO,
   * a device): it stays as it is, whatever the person chose.
   */
  | "foreign-unmoved"
  /** Written in the place of the repository's own, which is gone: the person chose so. */
  | "replaced"
  /** Written where the repository's own was, which is kept beside it and runs after it: the person chose so. */
  | "integrated"
  // Git looks for the hooks elsewhere (`core.hooksPath`), in a folder that git may track and another tool may write:
  // the plugin writes nothing there.
  /** The plugin's text is there, in a file that can be run. */
  | "elsewhere-current"
  | "elsewhere-none"
  /** Something else is there, or something that cannot be read, which may run the plugin's or not. */
  | "elsewhere-own"
  | "not-a-repository";

export type FoundHook = Exclude<HookState, "replaced" | "integrated">;

export const OWN_HOOK_CHOICES = ["replace", "integrate"] as const;
export type OwnHookChoice = (typeof OWN_HOOK_CHOICES)[number];

/** The text of each of the plugin's hooks runs the repository's own by this name. */
export const ownHookName = (name: string): string => `${name}.own`;

/** Where git looks for a repository's hooks, which a command asks once for all of them. */
export interface HooksPlace {
  /** The folder, as git holds it: trimmed, ` .githooks` would be read as another folder. Null where there is no repository. */
  folder: string | null;
  /** What `core.hooksPath` holds, or null where it is not set. */
  value: string | null;
}

export const hooksPlace = (root: string): HooksPlace => ({
  folder: gitValue(root, "rev-parse", "--git-path", "hooks"),
  value: gitValue(root, "config", "--get", "core.hooksPath"),
});

/**
 * The folder as git names it from the root, or a whole path where `core.hooksPath` holds one; empty where that key is
 * empty, null where there is no repository. The value may hold any character: a line shows it through `shownName`.
 */
export function hooksFolder(root: string, { folder, value } = hooksPlace(root)): string | null {
  return value === "" ? "" : folder === null ? null : slashes(folder);
}

/** What stands where the plugin's hook goes, before anything is written: `none` and `old` are for the plugin to correct. */
export type SeenHook = Exclude<FoundHook, "placed" | "updated" | "unplaced" | "old-held"> | "none" | "old";

export function seenHook(root: string, name: string, { folder: hooks, value }: HooksPlace): SeenHook {
  if (hooks === null) return "not-a-repository";
  // Git names `./` for an empty value, and runs no hook from the top of the worktree (git 2.53): it is no folder.
  if (value === "") return "elsewhere-none";
  if (value !== null) return foundElsewhere(root, join(resolve(root, hooks), name), name);
  const there = readHook(join(resolve(root, hooks), name));
  if (there === "none") return "none";
  // Never moved: a folder kept beside the plugin's hook would be run as the repository's own, and one taken away would
  // take what it holds.
  if (there === "other" || there === "unread") return "foreign-unmoved";
  // A link is the repository's own, and is moved as a file is: what it points to stays as it is.
  if (there === "link") return "foreign";
  if (there.whole && there.text === readFileSync(hookTemplate(name), "utf8") && there.runs) return "current";
  return there.text.split("\n").includes(`# honsha:${name}`) ? "old" : "foreign";
}

/**
 * Puts the plugin's hook in place. The repository's own stays as it is unless `own` says what the person chose for it,
 * and where git looks for the hooks elsewhere nothing is written, whatever `own` says.
 */
export function ensureHook(root: string, name: string, own?: undefined, place?: HooksPlace): FoundHook;
export function ensureHook(root: string, name: string, own?: OwnHookChoice, place?: HooksPlace): HookState;
export function ensureHook(root: string, name: string, own?: OwnHookChoice, place = hooksPlace(root)): HookState {
  const seen = seenHook(root, name, place);
  if (seen !== "none" && seen !== "old" && seen !== "foreign") return seen;

  const wanted = readFileSync(hookTemplate(name), "utf8");
  const folder = resolve(root, place.folder ?? "");
  const file = join(folder, name);
  if (seen === "none")
    return refused(() => mkdirSync(folder, { recursive: true })) || !put(file, wanted) ? "unplaced" : "placed";
  if (seen === "old") return put(file, wanted) ? "updated" : "old-held";
  if (own === undefined) return "foreign";
  const kept = join(folder, ownHookName(name));
  if (own === "integrate" && lstatSync(kept, { throwIfNoEntry: false }) !== undefined) {
    throw new Error(
      `${ownHookName(name)} is there already, beside a ${name} hook that is not the plugin's: tell the person, who keeps one of the two`,
    );
  }
  // The person's hook is moved only once the plugin's is written beside it, so that a folder that refuses a step leaves
  // it as it was.
  const draft = written(file, wanted);
  if (draft === null) return "foreign-unmoved";
  if (own === "integrate" && !moved(file, kept)) return dropped(draft, "foreign-unmoved");
  if (moved(draft, file)) return own === "integrate" ? "integrated" : "replaced";
  if (own === "integrate" && !moved(kept, file)) {
    throw new Error(
      `the ${name} hook is kept as ${ownHookName(name)}, and the plugin's could not take its place: tell the person, who names it ${name} again`,
    );
  }
  return dropped(draft, "foreign-unmoved");
}

/**
 * Takes the plugin's hook away, and says whether it did: the repository's own, where one was kept beside it, goes back
 * in its place. A copy where git looks elsewhere stays, since the person placed it.
 */
function dropHook(root: string, name: string, { folder: hooks, value } = hooksPlace(root)): boolean {
  if (hooks === null || value !== null) return false;
  const file = join(resolve(root, hooks), name);
  const there = readHook(file);
  if (typeof there === "string" || !there.text.split("\n").includes(`# honsha:${name}`)) return false;
  const kept = join(resolve(root, hooks), ownHookName(name));
  if (lstatSync(kept, { throwIfNoEntry: false }) !== undefined) return moved(kept, file);
  return !refused(() => rmSync(file));
}

export const hooksOf = (modules: readonly Module[]): GitHook[] => modules.flatMap(({ gitHooks }) => gitHooks ?? []);

export function dropHooksOff({ root, profile }: Project, place = hooksPlace(root)): void {
  for (const { name } of hooksOf(modulesOffIn(profile))) dropHook(root, name, place);
}

/**
 * On Windows git may take a copy out with CRLF (`core.autocrlf`), which the sh of Git for Windows runs as it is, so
 * there it is compared with LF. A copy that git tracks runs in every clone only where the index holds it as executable,
 * and one added on Windows enters the index without that mode.
 */
function foundElsewhere(root: string, file: string, name: string): SeenHook {
  let there: ReturnType<typeof readHook>;
  try {
    there = readHook(file);
  } catch (error) {
    // A throw would stop the doctor and a session's start. Git reaches no hook through a file, as `/dev/null`, or a
    // loop of links; in a folder that cannot be searched, what is there is not known.
    const { code } = error as NodeJS.ErrnoException;
    return code === "ENOTDIR" || code === "ELOOP" ? "elsewhere-none" : "elsewhere-own";
  }
  if (there === "none") return "elsewhere-none";
  if (typeof there === "string" || !there.whole || !there.runs) return "elsewhere-own";
  const text = process.platform === "win32" ? there.text.replaceAll("\r\n", "\n") : there.text;
  if (text !== readFileSync(hookTemplate(name), "utf8")) return "elsewhere-own";
  // Named literally: a pathspec reads `[`, `*` and `?` of the folder's name as a pattern, which may match another file.
  const indexed = git(root, "ls-files", "--stage", "--", `:(literal)${slashes(relative(root, file))}`) ?? "";
  return indexed === "" || indexed.startsWith("100755 ") ? "elsewhere-current" : "elsewhere-own";
}

/** Far more than any hook of the plugin's, and little enough to hold at once. */
const MOST_BYTES_READ = 64 * 1024;

interface ReadHook {
  text: string;
  whole: boolean;
  runs: boolean;
}

/**
 * Reads the start of a hook's file, which whoever writes the repository may have made anything: a link is not followed,
 * since what it points to may be shared, and a FIFO, a device or a folder is `other`, since it would hold or stop the
 * read. `unread` is what cannot be opened or read, and a file longer than `MOST_BYTES_READ` is given to its last whole
 * line.
 */
function readHook(file: string): "none" | "link" | "other" | "unread" | ReadHook {
  const there = lstatSync(file, { throwIfNoEntry: false });
  if (there === undefined) return "none";
  if (there.isSymbolicLink()) return "link";
  let descriptor: number;
  try {
    // What the descriptor is decides, and not what `lstat` saw: the file may be another by now, and Windows has neither
    // of the two flags and opens a folder too.
    descriptor = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  } catch (error) {
    // `ELOOP`: a link took the file's place after it was looked at.
    return (error as NodeJS.ErrnoException).code === "ELOOP" ? "link" : "unread";
  }
  try {
    let opened: Stats;
    try {
      opened = fstatSync(descriptor);
    } catch {
      return "unread";
    }
    if (!opened.isFile()) return "other";
    const bytes = Buffer.alloc(Math.min(opened.size, MOST_BYTES_READ));
    let count: number;
    try {
      count = readSync(descriptor, bytes, 0, bytes.length, 0);
    } catch {
      // A lock that another program holds on the file, as Windows has.
      return "unread";
    }
    const read = bytes.subarray(0, count).toString("utf8");
    const whole = opened.size <= MOST_BYTES_READ;
    return {
      // The last line of a part is cut, and could pass for the plugin's own line.
      text: whole ? read : read.slice(0, read.lastIndexOf("\n") + 1),
      whole,
      // Windows keeps no such mode, and git there runs a hook whatever it is: elsewhere git skips one that it cannot run.
      runs: process.platform === "win32" || (opened.mode & 0o111) !== 0,
    };
  } finally {
    closeSync(descriptor);
  }
}

const REFUSALS = new Set(["EACCES", "EBUSY", "EPERM", "EROFS"]);

/** Runs a change of the disk, and says whether the disk refused it; any other error is thrown. */
function refused(change: () => unknown): boolean {
  try {
    change();
    return false;
  } catch (error) {
    if (REFUSALS.has((error as NodeJS.ErrnoException).code ?? "")) return true;
    throw error;
  }
}

/**
 * Writes the plugin's hook beside `file`, under a name that git runs as no hook, and gives that name: null where the
 * folder refuses it, and then nothing is left of it.
 */
function written(file: string, text: string): string | null {
  const draft = `${file}.${randomBytes(6).toString("hex")}.honsha`;
  if (!refused(() => writeFileSync(draft, text, { mode: 0o755, flag: "wx" }))) return draft;
  rmSync(draft, { force: true });
  return null;
}

/** Renames a file, over what stands at `to`: false where the disk refuses it. */
const moved = (from: string, to: string): boolean => !refused(() => renameSync(from, to));

function dropped<T>(draft: string, state: T): T {
  rmSync(draft, { force: true });
  return state;
}

/**
 * Renames a new file over `file`, so that a link there is replaced and not written through, and the mode of a file that
 * git did not run is not kept. False where the folder or the file refuses it, and then nothing has changed.
 */
function put(file: string, text: string): boolean {
  const draft = written(file, text);
  return draft !== null && (moved(draft, file) || dropped(draft, false));
}
