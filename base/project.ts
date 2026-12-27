// What the commands share to know where they are: the project that has joined, and the folder of the plugin's state
// inside git's own.

import { existsSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { kindIn } from "./files.ts";
import { git, hasBranch } from "./git.ts";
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
  const defaultBranch = defaultFor(root, profile.defaultBranch);
  return { root, profile: { ...profile, defaultBranch, modulesOff: offFor(root, defaultBranch, profile.modulesOff) } };
}

const OF_ORIGIN = "refs/remotes/origin/";
const DEFAULT_OF_ORIGIN = `${OF_ORIGIN}HEAD`;
const USUAL = ["main", "master"];

/** A clone that does not know which branch of origin is its default one. */
export class UnknownDefault extends Error {
  constructor() {
    super(
      "this clone does not know which branch of origin is its default one, and a change is read against that branch. " +
        "`git remote set-head origin --auto` asks origin, once for each clone; where git answers that it is no valid ref, " +
        'the clone lacks that branch, and `git fetch origin "+refs/heads/*:refs/remotes/origin/*"` comes first',
    );
  }
}

/**
 * The branch that the person merges into, as a ref: origin's own default one, which the clone knows by a symbolic ref. One
 * of that name that is not symbolic is a branch that somebody called so. Where the clone does not know it, it is `main` or
 * `master` where origin has no other branch here, and is not guessed among more: whoever may push a branch may give it such
 * a name. With nothing of origin's here, it is the first there of the two, or null.
 */
function mergedInto(root: string): string | null {
  const usual = USUAL.map((name) => `refs/heads/${name}`);
  const refs = git(root, "for-each-ref", "--format=%(refname) %(symref)", OF_ORIGIN, ...usual) ?? "";
  const there = new Map(
    refs.split(/\r?\n/).map((line): [string, string] => {
      const [ref = "", leadsTo = ""] = line.split(" ");
      return [ref, leadsTo];
    }),
  );
  const own = there.get(DEFAULT_OF_ORIGIN) ?? "";
  if (own.startsWith(OF_ORIGIN)) return own;
  const ofOrigin = [...there.keys()].filter((ref) => ref.startsWith(OF_ORIGIN));
  const [only] = ofOrigin;
  if (only === undefined) return usual.find((ref) => there.has(ref)) ?? null;
  if (ofOrigin.length > 1 || !USUAL.includes(only.slice(OF_ORIGIN.length))) throw new UnknownDefault();
  return only;
}

/** The default branch that the profile names which the person merged, or null where the branch they merge into holds none. */
export function mergedDefault(root: string): string | null {
  const into = mergedInto(root);
  const text = into === null ? null : git(root, "show", `${into}:./${PROFILE_FILE}`);
  // One that is no JSON stands for the default of each key, as it does wherever a guard reads it.
  return text === null ? null : (guardedIn(text)?.defaultBranch ?? "main");
}

/**
 * The default branch of a project, where the folder's profile names this one: the one that the merged profile names. What a
 * change is read against, and which modules it may turn off, hangs on this branch: a branch that names another one, its own
 * among them, is held to the one that was merged until it is merged itself. The folder's name counts where no profile was
 * merged, as while a project joins, and where the branch that the merged one names is not here, so that a change can
 * correct it.
 */
function defaultFor(root: string, named: string): string {
  const merged = mergedDefault(root);
  return merged === null || merged === named || !hasBranch(root, merged) ? named : merged;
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
 * mends it would be refused. Where that one cannot be read either, the branch is `main`, every module is on, and which
 * host the project is on is not known.
 */
export function guardedKeys(root: string): Pick<Profile, "defaultBranch" | "modulesOff"> & { provider: string | null } {
  let text: string | null = null;
  try {
    text = profileText(root);
  } catch {
    // A file that is gone, or that the system does not let anyone read.
  }
  const now = text === null ? null : guardedIn(text);
  if (now !== null) return now;
  const committed = git(root, "show", `HEAD:./${PROFILE_FILE}`);
  return (
    (committed === null ? null : guardedIn(committed)) ?? { defaultBranch: "main", modulesOff: [], provider: null }
  );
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
 * The modules that are off for a guard, whatever is wrong with the project's profile: the keys that this needs are each
 * read alone. A profile that another key makes invalid must not switch a guard off.
 */
export function guardedProject(root: string): Pick<Profile, "modulesOff"> {
  const { defaultBranch, modulesOff } = guardedKeys(root);
  // Each edit and each line of a session waits for this: git is asked only where the answer may change something.
  if (modulesOff.length === 0) return { modulesOff };
  try {
    return { modulesOff: offFor(root, defaultFor(root, defaultBranch), modulesOff) };
  } catch (error) {
    // No command runs until the clone knows it, and meanwhile nothing that a branch says turns a guard off.
    if (error instanceof UnknownDefault) return { modulesOff: [] };
    throw error;
  }
}

/**
 * Whether the module of a host is on for a guard, whatever is wrong with the project's profile: where the folder's names
 * it, or the one that the person merged does. So a branch that names another host is still held to this one until it is
 * merged. Where one of the two does not let it be known which host it names, the module is on.
 */
export function guardedHost(root: string, name: string): boolean {
  const { defaultBranch, provider } = guardedKeys(root);
  if (provider === null || provider === name) return true;
  try {
    const merged = mergedProfile(root, defaultFor(root, defaultBranch));
    if (merged === null) return false;
    const held = guardedIn(merged)?.provider ?? null;
    return held === null || held === name;
  } catch (error) {
    if (error instanceof UnknownDefault) return true;
    throw error;
  }
}

/** The default branch for a guard's words, whatever is wrong with the project's profile: the folder's where none is known. */
export function guardedDefault(root: string): string {
  const { defaultBranch } = guardedKeys(root);
  try {
    return defaultFor(root, defaultBranch);
  } catch (error) {
    if (error instanceof UnknownDefault) return defaultBranch;
    throw error;
  }
}

/**
 * The branch that origin names as its default, where git knows it: a clone does, and a remote added later may not. It is
 * read from the whole name of the ref, which git makes no longer where a tag is called as the branch is.
 */
export const defaultOfOrigin = (root: string): string | null =>
  git(root, "symbolic-ref", DEFAULT_OF_ORIGIN)?.replace(/^refs\/remotes\/origin\//, "") ?? null;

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
