// What the commands share to know where they are: the project that has joined, and the folder of the plugin's state
// inside git's own.

import { existsSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { kindIn } from "./files.ts";
import { git } from "./git.ts";
import { findProjectRoot, noProfileAt, PROFILE_FILE } from "./paths.ts";
import { guardedIn, offIn, type Profile, profileText, readProfile } from "./profile.ts";

export type Log = (line: string) => void;

export interface Project {
  root: string;
  profile: Profile;
}

/**
 * Refuses a profile in a folder inside its repository, where a `.git` lies above it and none beside it. Git names files
 * from the top of the repository, and reads its hooks there: what is listed in the profile would match none of them, and
 * a safeguard that finds nothing lets everything through. A folder that no repository holds is not refused here.
 */
export function refuseInside(root: string): void {
  let top = root;
  while (!existsSync(join(top, ".git"))) {
    const parent = dirname(top);
    if (parent === top) return;
    top = parent;
  }
  if (top === root) return;
  throw new Error(
    `${PROFILE_FILE} is in ${root}, a folder inside the repository ${top}: the plugin works on a whole repository, by a profile at its top. Stop and tell the person, who has it moved there with the documents that go with it`,
  );
}

export function projectAt(folder: string): Project {
  const root = findProjectRoot(folder);
  if (root === null) {
    throw new Error(
      `${noProfileAt(folder)}: this repository has not joined the Honsha workflow, and the plugin does nothing in it. ` +
        "Joining is the person's to ask for, with `/honsha:join`: run no `honsha init` on your own",
    );
  }
  refuseInside(root);
  const profile = readProfile(root);
  return { root, profile: { ...profile, modulesOff: offFor(root, profile.defaultBranch, profile.modulesOff) } };
}

/**
 * Of the modules that a folder's profile turns off, those that are off: the ones that the default branch turns off too,
 * as origin has it where there is one. So a change that turns a module off is still held to that module until it is
 * merged. Where that branch holds no profile, as when a project joins, the folder's says it.
 */
function offFor(root: string, defaultBranch: string, named: string[]): string[] {
  if (named.length === 0) return [];
  const merged = mergedProfile(root, defaultBranch);
  if (merged === null) return named;
  const off = offIn(merged);
  return named.filter((name) => off.includes(name));
}

/**
 * The text of the profile that the default branch holds, as origin has that branch where there is one: what the person
 * merged, where a folder's may be a branch's alone. Null where that branch holds none, or is not there.
 */
export function mergedProfile(root: string, defaultBranch: string): string | null {
  for (const ref of [`refs/remotes/origin/${defaultBranch}`, `refs/heads/${defaultBranch}`]) {
    const held = git(root, "show", `${ref}:./${PROFILE_FILE}`);
    if (held !== null || git(root, "rev-parse", "--verify", "--quiet", ref) !== null) return held;
  }
  return null;
}

/**
 * The keys that the guards stand on, as the folder's profile gives them. One that cannot be read, as while an edit or a
 * merge is half done, is read as the last commit has it: it would otherwise turn every module on, and the edit that
 * mends it would be refused. Where that one cannot be read either, the branch is `main` and every module is on.
 */
export function guardedKeys(root: string): Pick<Profile, "defaultBranch" | "modulesOff"> {
  let text: string | null = null;
  try {
    text = profileText(root);
  } catch {
    // A file that is gone, or that the system does not let anyone read.
  }
  const now = text === null ? null : guardedIn(text);
  if (now !== null) return now;
  const committed = git(root, "show", `HEAD:./${PROFILE_FILE}`);
  return (committed === null ? null : guardedIn(committed)) ?? { defaultBranch: "main", modulesOff: [] };
}

/**
 * Whether nothing here can read the profile, neither the file nor the last commit's: every module is then taken as on,
 * and no command runs, so the edit that mends the file is the one way out.
 */
export function isUnreadable(root: string): boolean {
  const texts = [
    kindIn(root, PROFILE_FILE) === "file" ? readFileSync(join(root, PROFILE_FILE), "utf8") : null,
    git(root, "show", `HEAD:./${PROFILE_FILE}`),
  ];
  return texts.every((text) => text === null || guardedIn(text) === null);
}

/**
 * The project that a guard stands on, whatever is wrong with its profile: the keys that the guards need, each read
 * alone. A profile that another key makes invalid must not switch a guard off.
 */
export function guardedProject(root: string): Pick<Profile, "defaultBranch" | "modulesOff"> {
  const { defaultBranch, modulesOff } = guardedKeys(root);
  return { defaultBranch, modulesOff: offFor(root, defaultBranch, modulesOff) };
}

/**
 * The branch that origin names as its default, where git knows it: a clone does, and a remote added later may not. It is
 * read from the whole name of the ref, which git makes no longer where a tag is called as the branch is.
 */
export const defaultOfOrigin = (root: string): string | null =>
  git(root, "symbolic-ref", "refs/remotes/origin/HEAD")?.replace(/^refs\/remotes\/origin\//, "") ?? null;

/** Where the plugin's state is in git's own folder: that of the worktree, and that of the repository. */
interface StateFolders {
  own: string;
  shared: string;
}

// What git answered for each root in this process, which is one command, one hook or one file of tests, with what the
// root's `.git` was when git was asked: a start of git is what a command waits for, and one command asks often.
const keptFolders = new Map<string, { gitEntry: string; folders: StateFolders }>();

/**
 * What a root's `.git` is: its path, and "folder", or the text of a worktree's file `.git`, which names git's folder
 * of that worktree; found from the root upward, as `findProjectRoot` finds it. Null where there is none.
 */
function gitEntryOf(root: string): string | null {
  let folder = root;
  for (;;) {
    const entry = join(folder, ".git");
    try {
      const stats = statSync(entry, { throwIfNoEntry: false });
      if (stats !== undefined) return `${entry}\n${stats.isDirectory() ? "folder" : readFileSync(entry, "utf8")}`;
    } catch {
      // One that cannot be read keeps nothing: git is asked, and says what is wrong with it.
      return null;
    }
    const parent = dirname(folder);
    if (parent === folder) return null;
    folder = parent;
  }
}

/**
 * Git is asked once for a root in a process, and again where the root's `.git` is no longer what it was then, as when
 * its worktree was removed, moved or added again, and git may have given its folder to another worktree.
 */
function stateFolders(root: string, ask: typeof git): StateFolders {
  const key = resolve(root);
  // Read before git is asked: a `.git` that changes meanwhile is another at the next call, and git is asked again.
  const gitEntry = gitEntryOf(key);
  const kept = keptFolders.get(key);
  if (kept !== undefined && gitEntry !== null && kept.gitEntry === gitEntry) return kept.folders;
  keptFolders.delete(key);
  const answer = ask(root, "rev-parse", "--git-path", "honsha", "--git-common-dir");
  if (answer === null) throw new Error(`${root} is not a git repository`);
  const [own = "", common = ""] = answer.split("\n");
  const folders = { own: resolve(root, own), shared: resolve(root, common, "honsha") };
  if (gitEntry !== null) keptFolders.set(key, { gitEntry, folders });
  return folders;
}

/**
 * The folder where the plugin keeps a project's state that is never committed: inside git's own folder. `ask` is the
 * git that is asked, another in a test alone.
 */
export const stateFolder = (root: string, ask: typeof git = git): string => stateFolders(root, ask).own;

/**
 * The same folder for what outlives a worktree, or is read from another one: in the repository's own folder of git,
 * which every worktree shares. Outside a worktree the two are one.
 */
export const sharedStateFolder = (root: string): string => stateFolders(root, git).shared;

/**
 * The folders of this machine that an agent may write before a path of what is then committed: the project's, the main
 * one, which holds the packs of its worktrees, and the person's home. An inner one comes before the one that holds it.
 */
export function machineFolders(root: string): string[] {
  return [root, dirname(dirname(sharedStateFolder(root))), homedir()];
}
