// What the commands share to know where they are: the project that has joined, and the folder of the plugin's state
// inside git's own.

import { readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { kindIn } from "./files.ts";
import { git, hasBranch } from "./git.ts";
import { asObject } from "./json.ts";
import { findProjectRoot, holderOf, noProfileAt, PROFILE_FILE } from "./paths.ts";
import {
  guardedIn,
  isBranchName,
  type Key,
  offIn,
  type Profile,
  profileText,
  readingIn,
  readProfile,
} from "./profile.ts";
import { allModules } from "./registry.ts";
import { asPath } from "./text.ts";

export type Log = (line: string) => void;

export interface Project {
  root: string;
  profile: Profile;
}

/**
 * Throws where the profile is in a folder inside its repository: git names files and runs its hooks from the top, so
 * what the profile lists would match none of them, and a safeguard that finds nothing lets everything through. A folder
 * that no repository holds is not refused.
 */
export function refuseInside(root: string): void {
  const top = holderOf(root);
  if (top === null) return;
  const inside = relative(top, root).replaceAll(sep, "/");
  throw new Error(
    `${PROFILE_FILE} is in ${asPath(inside)}, a folder inside the repository ${top}: the plugin works on a whole repository, by a profile at its top. Stop and tell the person, who has it moved there with the documents that go with it`,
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
  const into = mergedInto(root);
  const defaultBranch = defaultFor(root, profile.defaultBranch, into);
  const modulesOff = offFor(root, defaultBranch, profile.modulesOff, into);
  const reading = readingFor(profile, mergedProfile(root, defaultBranch, into));
  return { root, profile: { ...profile, defaultBranch, modulesOff, ...reading } };
}

const OF_ORIGIN = "refs/remotes/origin/";
const DEFAULT_OF_ORIGIN = `${OF_ORIGIN}HEAD`;
const USUAL = ["main", "master"];

const NOT_KNOWN =
  "this clone does not know which branch of origin is its default one, and a change is read against that branch. " +
  "`git remote set-head origin --auto` asks origin, once for each clone; where git answers that it is no valid ref, " +
  'the clone lacks that branch, and `git fetch origin "+refs/heads/*:refs/remotes/origin/*"` comes first';

export class UnknownDefault extends Error {
  constructor(why = NOT_KNOWN) {
    super(why);
  }
}

/** The refs that are here by these patterns, each with the one that it leads to where it is symbolic. */
function refsWith(root: string, ...patterns: string[]): Map<string, string> {
  const refs = git(root, "for-each-ref", "--format=%(refname) %(symref)", ...patterns) ?? "";
  return new Map(
    refs.split(/\r?\n/).map((line): [string, string] => {
      const [ref = "", leadsTo = ""] = line.split(" ");
      return [ref, leadsTo];
    }),
  );
}

/**
 * The ref of the branch that a clone takes for the default one, or null where there is none. Whoever may push a branch may call it
 * `main` or `HEAD`, so only a symbolic `HEAD` of origin counts, and without one `main` or `master` where origin has no
 * other branch here: anything else of origin's throws. With nothing of origin's here, the first of the two on this
 * machine counts.
 */
function ownDefault(root: string): string | null {
  const usual = USUAL.map((name) => `refs/heads/${name}`);
  const there = refsWith(root, OF_ORIGIN, ...usual);
  const own = there.get(DEFAULT_OF_ORIGIN) ?? "";
  if (own.startsWith(OF_ORIGIN)) return own;
  const ofOrigin = [...there.keys()].filter((ref) => ref.startsWith(OF_ORIGIN));
  const [only] = ofOrigin;
  if (only === undefined) return usual.find((ref) => there.has(ref)) ?? null;
  if (ofOrigin.length > 1 || !USUAL.includes(only.slice(OF_ORIGIN.length))) throw new UnknownDefault();
  return only;
}

/** Where a clone keeps the person's word on the branch that they merge into. No push and no fetch carries it. */
export const SAID_DEFAULT = "honsha.defaultBranch";

const saidDefault = (root: string): string | null => git(root, "config", "--local", "--get", SAID_DEFAULT);

interface MergedInto {
  branch: string;
  /** The text of the profile that it holds, or null. */
  profile: string | null;
  /** Whether it is one of origin's or the one that the person said, and not a local branch by its usual name. */
  known: boolean;
}

/** The branch that the person merges into: the clone's default one, or while that holds no profile the one they said. */
function mergedInto(root: string): MergedInto | null {
  const own = ownDefault(root);
  if (own === null) return null;
  const known = own.startsWith(OF_ORIGIN);
  const profile = git(root, "show", `${own}:./${PROFILE_FILE}`);
  const said = known && profile === null ? saidDefault(root) : null;
  return isBranchName(said)
    ? { branch: said, profile: profileOn(root, said), known }
    : { branch: own.replace(/^refs\/(?:remotes\/origin|heads)\//, ""), profile, known };
}

const defaultIn = (profile: string | null): string | null =>
  // One that is no JSON stands for the default of each key, as it does wherever a guard reads it.
  profile === null ? null : (guardedIn(profile)?.defaultBranch ?? "main");

/** The default branch by the profile that the person merged, or null where the branch they merge into holds none. */
export const mergedDefault = (root: string): string | null => defaultIn(mergedInto(root)?.profile ?? null);

/**
 * The default branch by the merged profile, and not by the folder's (`named`): a branch could else name itself, and so
 * choose what it is read against and which modules it turns off. The folder's counts where the branch that the merged
 * one names is not here, so that a change can correct it. Where no profile was merged it is to name the branch that the
 * person merges into, where that is known: git tells it from a proposer's own by nothing else.
 */
function defaultFor(root: string, named: string, into = mergedInto(root)): string {
  const merged = defaultIn(into?.profile ?? null);
  if (merged !== null) return merged === named || !hasBranch(root, merged) ? named : merged;
  if (into === null || !into.known || into.branch === named) return named;
  // Whoever holds origin names its branch, and git takes a name that reads as a sentence.
  const shown = isBranchName(into.branch) ? `\`${into.branch}\`` : "another, by a name that a profile does not take";
  throw new UnknownDefault(
    `${PROFILE_FILE} names \`${named}\` as the default branch, and the one that this clone knows is ${shown}, which holds no ${PROFILE_FILE}. ` +
      `Stop and ask the person which of the two they merge into: where it is \`${named}\`, they run \`git config ${SAID_DEFAULT} ${named}\`, once in each clone; ` +
      "where it is the other, they correct `defaultBranch`",
  );
}

/**
 * A module is off only where the merged profile turns it off too, so that a change that turns one off is held to it
 * until it is merged. Where no profile was merged, as when a project joins, the folder's says it, but of those
 * that have a change read: whoever proposes the profile would else choose that nobody reads it.
 */
function offFor(root: string, defaultBranch: string, named: string[], into: MergedInto | null): string[] {
  if (named.length === 0) return [];
  const merged = mergedProfile(root, defaultBranch, into);
  if (merged === null) {
    const reading = allModules().filter(({ reviewers }) => reviewers !== undefined);
    return named.filter((name) => reading.every((module) => module.name !== name));
  }
  const off = offIn(merged);
  return named.filter((name) => off.includes(name));
}

/**
 * How a change is read is the merged profile's to say until it is merged itself, and the plugin's own where none was
 * merged. Anyone reads the repository where either of the two says so, and that not everyone does counts where both do.
 */
function readingFor(own: Profile, merged: string | null): Pick<Profile, "activities" | "public"> {
  const held = readingIn(merged ?? "{}");
  const isUnsaid = own.public === null || held.public === null;
  return {
    activities: { ...own.activities, review: held.review },
    public: own.public === true || held.public === true || (isUnsaid ? null : false),
  };
}

/**
 * The text of the profile that the person merged, and not what a branch alone holds: the default branch's or, where
 * that one holds none or is only what the folder names, the profile of the branch that they merge into. Null where
 * neither holds one.
 */
export function mergedProfile(root: string, defaultBranch: string, into = mergedInto(root)): string | null {
  if (into?.branch === defaultBranch) return into.profile;
  const merged = defaultIn(into?.profile ?? null);
  const held = merged === null || merged === defaultBranch ? profileOn(root, defaultBranch) : null;
  return held ?? into?.profile ?? null;
}

/**
 * What the merged profile says under a key, whatever a change says there: the key's default where it says nothing that
 * the key admits, and null where no profile was merged, as in a project that is joining.
 */
export function mergedValue<Value>({ root, profile }: Project, name: string, key: Key<Value>): Value | null {
  const merged = mergedProfile(root, profile.defaultBranch);
  if (merged === null) return null;
  try {
    const value = asObject(JSON.parse(merged))[name];
    return key.isValid(value) ? (value as Value) : key.default;
  } catch {
    return key.default;
  }
}

/** The text of the profile that a branch holds, origin's where there is one. */
function profileOn(root: string, branch: string): string | null {
  for (const ref of [`refs/remotes/origin/${branch}`, `refs/heads/${branch}`]) {
    const held = git(root, "show", `${ref}:./${PROFILE_FILE}`);
    if (held !== null || git(root, "rev-parse", "--verify", "--quiet", ref) !== null) return held;
  }
  return null;
}

/**
 * The folder's keys, or the last commit's where the file cannot be read, as while an edit or a merge is half done:
 * every module would else be on, and the edit that mends the file refused. Where neither can be read every module is
 * on, and a null `provider` is a host that is not known.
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
 * Where neither the file nor the last commit's can be read, every module is taken as on and no command runs: the edit
 * that mends the file is the one way out.
 */
export function isUnreadable(root: string): boolean {
  const texts = [
    kindIn(root, PROFILE_FILE) === "file" ? readFileSync(join(root, PROFILE_FILE), "utf8") : null,
    git(root, "show", `HEAD:./${PROFILE_FILE}`),
  ];
  return texts.every((text) => text === null || guardedIn(text) === null);
}

/** The modules that are off for a guard, which a profile that another key makes invalid must not switch off. */
export function guardedProject(root: string): Pick<Profile, "modulesOff"> {
  const { defaultBranch, modulesOff } = guardedKeys(root);
  // Each edit and each line of a session waits for this: git is asked only where the answer may change something.
  if (modulesOff.length === 0) return { modulesOff };
  try {
    const into = mergedInto(root);
    return { modulesOff: offFor(root, defaultFor(root, defaultBranch, into), modulesOff, into) };
  } catch (error) {
    // No command runs until the clone knows it, and meanwhile nothing that a branch says turns a guard off.
    if (error instanceof UnknownDefault) return { modulesOff: [] };
    throw error;
  }
}

/**
 * Whether the module of a host is on for a guard: where the folder's profile names it or the merged one does, so that a
 * branch that names another host is held to this one until it is merged. Where either does not let its host be known,
 * the module is on.
 */
export function guardedHost(root: string, name: string): boolean {
  const { defaultBranch, provider } = guardedKeys(root);
  if (provider === null || provider === name) return true;
  try {
    const into = mergedInto(root);
    const merged = mergedProfile(root, defaultFor(root, defaultBranch, into), into);
    if (merged === null) return false;
    const held = guardedIn(merged)?.provider ?? null;
    return held === null || held === name;
  } catch (error) {
    if (error instanceof UnknownDefault) return true;
    throw error;
  }
}

/** The default branch for a guard's words: the folder's where it is not known which one counts. */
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
 * Each branch that the person may merge into, for a guard: what the folder's profile names is one of them, and not the
 * only one, since a change may name another there. The others are the default one of each remote, or a usual name where
 * the clone does not know origin's, whether it is here or not, the one that the person said, and what the profile on any
 * of these names.
 */
export function guardedBranches(root: string): string[] {
  const usual = USUAL.flatMap((name) => [OF_ORIGIN + name, `refs/heads/${name}`]);
  const there = refsWith(root, "refs/remotes/*/HEAD", ...usual);
  const said = saidDefault(root);
  const isKnown = Boolean(there.get(DEFAULT_OF_ORIGIN));
  const refs = [
    ...[...there.values()].filter((leadsTo) => leadsTo !== ""),
    ...(isKnown ? [] : usual.filter((ref) => there.has(ref))),
    ...(said === null ? [] : [OF_ORIGIN + said, `refs/heads/${said}`]),
  ];
  const names = refs.flatMap((ref) => [
    ref.replace(/^refs\/(?:remotes\/[^/]+|heads)\//, ""),
    defaultIn(git(root, "show", `${ref}:./${PROFILE_FILE}`)),
  ]);
  return [...new Set([guardedKeys(root).defaultBranch, ...(isKnown ? [] : USUAL), ...names.filter(isBranchName)])];
}

/**
 * Null where git does not know it, as for a remote that was added later. The ref is asked for by its whole name, since
 * git lengthens the short one where a tag is called as the branch is.
 */
export const defaultOfOrigin = (root: string): string | null =>
  git(root, "symbolic-ref", DEFAULT_OF_ORIGIN)?.replace(/^refs\/remotes\/origin\//, "") ?? null;

/** Where the plugin's state is in git's own folder: that of the worktree, and that of the repository. */
interface StateFolders {
  own: string;
  shared: string;
}

// Kept for the life of the process, since a command waits for each start of git and asks often. `gitEntry` is what the
// root's `.git` was when git was asked.
const keptFolders = new Map<string, { gitEntry: string; folders: StateFolders }>();

/**
 * The path of the root's `.git`, with "folder" or, in a worktree, the text of the file, which names git's folder of
 * that worktree. Null where there is none.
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
 * Git is asked again where the root's `.git` is not what it was: a worktree may have been removed or moved, and git may
 * have given its folder to another.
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
 * Where the plugin keeps the state that is never committed, inside git's own folder. `ask` is another git in a test
 * alone.
 */
export const stateFolder = (root: string, ask: typeof git = git): string => stateFolders(root, ask).own;

/**
 * The same for what outlives a worktree or is read from another one: every worktree shares it, and outside a worktree
 * the two are one.
 */
export const sharedStateFolder = (root: string): string => stateFolders(root, git).shared;

/**
 * The folders of this machine that an agent may write before a path in what is then committed, an inner one before the
 * one that holds it. The second is the project's main folder, which holds the packs of its worktrees.
 */
export function machineFolders(root: string): string[] {
  return [root, dirname(dirname(sharedStateFolder(root))), homedir()];
}
