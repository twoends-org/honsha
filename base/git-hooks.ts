// The git hooks of a project, which its modules give: how one is placed, found and taken away. Git does not clone
// hooks, so `honsha init` places them and every session's start places them again where they are missing or old, and
// takes away the ones of a module that is off.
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
  statSync,
  writeFileSync,
} from "node:fs";
import { join, relative, resolve } from "node:path";
import { git, gitValue } from "./git.ts";
import type { Module } from "./module.ts";
import { holdsProfile } from "./paths.ts";
import type { Project } from "./project.ts";
import { allModules, modulesOffIn } from "./registry.ts";
import { shownName } from "./text.ts";

/** A hook that a module gives. */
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

/** The file of a hook's text as a line shows it to a person, with forward slashes as the other paths. */
export const shownTemplate = (name: string): string => hookTemplate(name).replaceAll("\\", "/");

export type HookState =
  /** Written where there was none. */
  | "placed"
  /** Rewritten, since the plugin's text changed. */
  | "updated"
  /** None is there, and the folder refuses a new file: no hook runs. */
  | "unplaced"
  /** A copy of the plugin's hook is there that is not its text of today and cannot be renewed: it stays as it is. */
  | "old-held"
  | "current"
  /** Another hook is there, the repository's own, which the plugin does not touch until the person chose. */
  | "foreign"
  /**
   * What stands there cannot be read or moved (a right denied, a lock that another program holds), or is no file (a
   * folder, a FIFO, a device): whatever the person chose, the plugin neither replaces it nor keeps it beside its own.
   */
  | "foreign-unmoved"
  /** Written in the place of the repository's own, which is gone: the person chose so. */
  | "replaced"
  /** Written where the repository's own was, which is kept beside it and runs after it: the person chose so. */
  | "integrated"
  // Git looks for the hooks elsewhere (`core.hooksPath`): a folder that git may track and another tool may write, where
  // the plugin writes nothing, and says what it finds by `hooksFolder`.
  /** The plugin's text is there, in a file that git runs. */
  | "elsewhere-current"
  /** A copy of the plugin's hook is there that is not its text of today, or that git cannot run. */
  | "elsewhere-old"
  /** No hook of that name is there, so git runs none. */
  | "elsewhere-none"
  /** Another hook is there, which may run the plugin's or not: a link, a folder or a file without its line. */
  | "elsewhere-own"
  /** What stands there cannot be read, the folder searched or the file opened, so what it is is not known. */
  | "elsewhere-unread"
  /** What `core.hooksPath` names is no folder, or the value is empty, so git runs no hook from it. */
  | "elsewhere-off"
  | "not-a-repository";

/** What the lines of `foreign-unmoved` say of the hook, the doctor's and `honsha init`'s alike. */
export const unmoved = (name: string): string =>
  `what stands under the name ${name} in the repository's hooks folder cannot be read or moved, or is no file, so ` +
  "the plugin cannot place its hook there whatever the person chooses";

/** What the lines of `unplaced` say, the doctor's and `honsha init`'s alike. */
export const UNPLACED = "the repository's hooks folder refuses a new file, so the plugin cannot place its hook there";

/** What the lines of `old-held` say, the doctor's and `honsha init`'s alike. */
export const OLD_HELD =
  "the copy of it in the repository's hooks folder is not the plugin's text of today, and cannot be renewed: another " +
  "program holds it, or the folder refuses a new file. It stays as it is";

/** How a hook is found by whoever brings no choice of the person's. */
export type FoundHook = Exclude<HookState, "replaced" | "integrated">;

/** What the person chose for a hook of the repository's own that is where the plugin's goes. */
export const OWN_HOOK_CHOICES = ["replace", "integrate"] as const;
export type OwnHookChoice = (typeof OWN_HOOK_CHOICES)[number];

/** The name under which a hook of the repository's own is kept beside the plugin's, whose text runs it by that name. */
export const ownHookName = (name: string): string => `${name}.own`;

/** Where git looks for a repository's hooks: what a command asks once, however many hooks it has in place. */
interface HooksPlace {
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
 * The folder where git looks for the hooks, as git names it from the root, with forward slashes: a path from the
 * root where `core.hooksPath` holds one, a whole path of the machine where it holds one, as a key set for the machine
 * does, empty where the key is, and null in a folder that is no repository. A line shows it through `shownName`, since
 * the value may hold any character.
 */
export function hooksFolder(root: string, { folder, value } = hooksPlace(root)): string | null {
  return value === "" ? "" : (folder?.replaceAll("\\", "/") ?? null);
}

/**
 * Why the git hooks of the plugin do nothing in a project, as a line, or null where they act: they read the profile at
 * the top of the repository, and a project may be a folder inside it.
 */
export function hooksPass(root: string): string | null {
  const top = git(root, "rev-parse", "--show-toplevel");
  if (top === null || holdsProfile(top) || git(root, "rev-parse", "--show-prefix") === "") return null;
  return (
    "off      the git hooks: they read the profile at the top of the repository, and this project is a folder inside it. " +
    "No commit and no push is checked here by them"
  );
}

/**
 * Has the plugin's hook in place, and says how it found the place. A hook that is not the plugin's is the
 * repository's own: it stays as it is unless `own` says what the person chose for it. Where git looks for the hooks
 * elsewhere, nothing is written whatever `own` says.
 */
export function ensureHook(root: string, name: string, own?: undefined, place?: HooksPlace): FoundHook;
export function ensureHook(root: string, name: string, own?: OwnHookChoice, place?: HooksPlace): HookState;
export function ensureHook(root: string, name: string, own?: OwnHookChoice, place = hooksPlace(root)): HookState {
  const { folder: hooks, value } = place;
  if (hooks === null) return "not-a-repository";
  // Git names `./` for an empty value, and runs no hook from the top of the worktree (git 2.53): it is no folder.
  if (value === "") return "elsewhere-off";
  if (value !== null) return foundElsewhere(root, resolve(root, hooks), name);

  const wanted = readFileSync(hookTemplate(name), "utf8");
  const folder = resolve(root, hooks);
  const file = join(folder, name);
  const there = readHook(file);
  if (there === "none")
    return refused(() => mkdirSync(folder, { recursive: true })) || !put(file, wanted) ? "unplaced" : "placed";
  // What cannot be read, or is no file, is not the plugin's, and is not moved: a folder kept beside the plugin's hook
  // as its own would be run, and one taken away would take what it holds.
  if (there === "other" || there === "unread") return "foreign-unmoved";
  // A link is the repository's own, and is moved as a file is: what it points to stays as it is.
  const found = there === "link" ? null : there;
  if (found?.whole === true && found.text === wanted && found.runs) return "current";
  if (found?.text.split("\n").includes(`# honsha:${name}`) === true) return put(file, wanted) ? "updated" : "old-held";
  if (own === undefined) return "foreign";
  const kept = join(folder, ownHookName(name));
  // One was kept before, and a third hook came after it: which of the two runs is the person's to say.
  if (own === "integrate" && lstatSync(kept, { throwIfNoEntry: false }) !== undefined) {
    throw new Error(
      `${ownHookName(name)} is there already, beside a ${name} hook that is not the plugin's: tell the person, who keeps one of the two`,
    );
  }
  // The person's hook is moved only once the plugin's text is written beside it: where the folder refuses a step, it
  // is as it was, and the line that says "nothing was changed" is true.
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
 * Takes the plugin's hook away, where the module that gives it is off: the repository's own, where one was kept beside
 * it, is back in its place. Any other hook stays, and so does a copy that the person placed where git looks elsewhere.
 * It says whether it took one away.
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

/** The git hooks that these modules give. */
export const hooksOf = (modules: readonly Module[]): GitHook[] => modules.flatMap(({ gitHooks }) => gitHooks ?? []);

/** Takes away the hooks of every module that is off in the project, which would go on holding it to what it left out. */
export function dropHooksOff({ root, profile }: Project, place = hooksPlace(root)): void {
  for (const { name } of hooksOf(modulesOffIn(profile))) dropHook(root, name, place);
}

/**
 * What stands in the folder of `core.hooksPath` under a hook's name, read and never written. A copy that git takes
 * out on Windows has the line ends of `core.autocrlf`, which the sh of Git for Windows runs as they are: there it is
 * read with LF. Git runs a file where it can be run and, where git tracks it, where its mode in the index is that of a
 * file that can be run: one added on Windows, which keeps no mode, enters the index without it, and a clone on Linux
 * or macOS does not run it.
 */
function foundElsewhere(root: string, folder: string, name: string): FoundHook {
  let isFolder: boolean;
  try {
    isFolder = statSync(folder, { throwIfNoEntry: false })?.isDirectory() === true;
  } catch {
    // A path that is not there, or that goes through a file, gives no stat and throws nothing; what cannot be looked at
    // throws (a folder above that cannot be searched, a loop of links), and git runs no hook from there either.
    isFolder = false;
  }
  if (!isFolder) return "elsewhere-off";
  const file = join(folder, name);
  let there: ReturnType<typeof readHook>;
  try {
    there = readHook(file);
  } catch {
    // A folder that can be looked at and not searched: what stands there is not known, and the doctor says so, where a
    // throw would stop it and a session's start.
    return "elsewhere-unread";
  }
  if (there === "none") return "elsewhere-none";
  if (there === "link" || there === "other") return "elsewhere-own";
  if (there === "unread") return "elsewhere-unread";
  const text = process.platform === "win32" ? there.text.replaceAll("\r\n", "\n") : there.text;
  // Named literally: a pathspec reads `[`, `*` and `?` of the folder's name as a pattern, which may match another file.
  const indexed = git(root, "ls-files", "--stage", "--", `:(literal)${relative(root, file).replaceAll("\\", "/")}`);
  const runs = there.runs && (indexed === null || indexed === "" || indexed.startsWith("100755 "));
  if (there.whole && runs && text === readFileSync(hookTemplate(name), "utf8")) return "elsewhere-current";
  return there.text.split(/\r?\n/).includes(`# honsha:${name}`) ? "elsewhere-old" : "elsewhere-own";
}

/** The most of a hook's file that is read: far more than any text of the plugin's, and little enough to hold at once. */
const MOST_READ = 64 * 1024;

/** A hook's file as it was read: its text, whether that is the whole of it, and whether git can run it. */
interface ReadHook {
  text: string;
  whole: boolean;
  runs: boolean;
}

/**
 * Reads the file of a hook, which whoever writes the repository may have made anything: `none` where there is none,
 * `link` where it is a link, and `other` where it is no plain file, neither of which is read, `unread` where it cannot be opened or read (a right
 * denied, a lock, a socket), and else its first `MOST_READ` bytes, to the last whole line. A link is the repository's
 * own whatever it points to, a file that is not there included: the plugin's hook is a file of its own,
 * and what a link points to is shared with who knows what. The file is opened once, not following a link and not
 * waiting on a FIFO where the system can say so, and what that descriptor is decides: a FIFO, a device or a folder
 * would hold or stop the read, and a file too large for a string would stop it.
 */
function readHook(file: string): "none" | "link" | "other" | "unread" | ReadHook {
  const there = lstatSync(file, { throwIfNoEntry: false });
  if (there === undefined) return "none";
  if (there.isSymbolicLink()) return "link";
  let descriptor: number;
  try {
    // Windows has neither of the two flags, and opens a folder too: what the descriptor is decides, there as elsewhere.
    descriptor = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  } catch (error) {
    // A link that took the file's place after it was looked at is a link; anything else that cannot be opened is unread.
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
    const bytes = Buffer.alloc(Math.min(opened.size, MOST_READ));
    let count: number;
    try {
      count = readSync(descriptor, bytes, 0, bytes.length, 0);
    } catch {
      // A lock that another program holds on the file, as Windows has.
      return "unread";
    }
    const read = bytes.subarray(0, count).toString("utf8");
    const whole = opened.size <= MOST_READ;
    return {
      // The last line of a part is cut, and is no line: the plugin's own line in it would be read where it is not.
      text: whole ? read : read.slice(0, read.lastIndexOf("\n") + 1),
      whole,
      // Windows keeps no such mode, and git there runs a hook whatever it is: elsewhere git skips one that it cannot run.
      runs: process.platform === "win32" || (opened.mode & 0o111) !== 0,
    };
  } finally {
    closeSync(descriptor);
  }
}

/** The errors by which a folder or a file refuses a change: a right denied, a lock, a system that is read only. */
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
 * Writes the plugin's hook beside `file`, under a name of its own that git runs as no hook, as a new file that git
 * can run: its name, or null where the folder refuses it, and then nothing is left of it.
 */
function written(file: string, text: string): string | null {
  const draft = `${file}.${randomBytes(6).toString("hex")}.honsha`;
  // A name that is there already is not written over: `wx` refuses it.
  if (!refused(() => writeFileSync(draft, text, { mode: 0o755, flag: "wx" }))) return draft;
  rmSync(draft, { force: true });
  return null;
}

/** Renames a file, over what stands at `to`: false where the disk refuses it. */
const moved = (from: string, to: string): boolean => !refused(() => renameSync(from, to));

/** Takes away a draft that did not take its place, and gives the state that says so. */
function dropped<T>(draft: string, state: T): T {
  rmSync(draft, { force: true });
  return state;
}

/**
 * Writes the plugin's hook in the place of `file`, as a new file that git runs: written beside it, and renamed over
 * it, so that a link that stood there is replaced and not written through, and a file that git did not run is not
 * kept with its mode. False where the folder or the file refuses it, and then nothing has changed.
 */
function put(file: string, text: string): boolean {
  const draft = written(file, text);
  return draft !== null && (moved(draft, file) || dropped(draft, false));
}

/**
 * What `honsha init` and `honsha doctor` say alike of a repository where git looks for its hooks elsewhere than in
 * its own folder. `where` is that place, as `core.hooksPath` names it, and empty where the value is: it is shown as
 * a name is shown, on one line whatever it holds.
 */
export function elsewhereWords(
  name: string,
  where: string,
): { folder: string; looks: string; off: string; unread: string; chmod: string } {
  const folder = shownName(where);
  const looks = `git looks for the hooks in \`${folder}\` (\`core.hooksPath\`)`;
  const off =
    where === ""
      ? "`core.hooksPath` is empty, so git looks for no hook in the repository"
      : `${looks}, which is no folder, so git runs no hook of the repository`;
  const unread = `${looks}, and what stands there under the name ${name} cannot be read, so the plugin cannot tell what it is`;
  return { folder, looks, off, unread, chmod: `\`git update-index --chmod=+x ${folder}/${name}\`` };
}
