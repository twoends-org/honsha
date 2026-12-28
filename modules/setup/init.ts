// `honsha init`: makes a repository join. It writes only what is missing, so it is safe to run again, which is also how
// a project receives a document that a later version of the plugin adds.

import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { kindIn, refuseLink } from "../../base/files.ts";
import {
  ensureHook,
  hooksFolder,
  hooksPlace,
  type HookState,
  type OwnHookChoice,
  ownHookName,
} from "../../base/git-hooks.ts";
import { git, hasBranch, mustGit } from "../../base/git.ts";
import { hostOf, hosts } from "../../base/host.ts";
import { keeperOf } from "../../base/keeper.ts";
import { findProjectRoot, holdsProfile, PROFILE_FILE } from "../../base/paths.ts";
import {
  BRANCH_NAME,
  defaultProfile,
  FORMAT,
  isBranchName,
  parseProfile,
  type Profile,
  readProfile,
} from "../../base/profile.ts";
import {
  defaultOfOrigin,
  guardedProject,
  type Log,
  projectAt,
  refuseInside,
  SAID_DEFAULT,
  UnknownDefault,
} from "../../base/project.ts";
import { isUnsaid } from "../../base/readers.ts";
import { modulesOn } from "../../base/registry.ts";
import { shownBranch, shownName, slashes } from "../../base/text.ts";
import { elsewhereWords, OLD_HELD, unmoved, UNPLACED } from "./hook-words.ts";

const PROJECT_TEMPLATES = join(import.meta.dirname, "documents");
export const PROJECT_DOCS = "docs/project";
export const DOCUMENTS = readdirSync(PROJECT_TEMPLATES).toSorted();

function detectDefaultBranch(root: string): string {
  const ofOrigin = defaultOfOrigin(root);
  if (ofOrigin !== null) return ofOrigin;
  for (const usual of ["main", "master"]) {
    if (hasBranch(root, usual)) return usual;
  }
  return git(root, "branch", "--show-current") || defaultProfile().defaultBranch;
}

function detectProvider(root: string): string {
  const address = git(root, "remote", "get-url", "origin");
  if (!address) return "none";
  // A server whose name does not say what it is reads as another host: the person corrects it.
  return hosts().find((host) => host.holds(address))?.name ?? "other";
}

function detectedProfile(root: string, defaultBranch: string, modulesOff: string[]): Profile {
  return { ...defaultProfile(), format: FORMAT, defaultBranch, provider: detectProvider(root), modulesOff };
}

/**
 * What `honsha init` writes is the change of the repository's first work, so it starts from a commit of the branch that
 * the person merges into, with nothing uncommitted. Git takes names that the profile refuses, and with one of those
 * every later command would refuse the profile.
 */
function branchToJoinOn(root: string, said: string | undefined): string {
  // Before the check: past it TypeScript narrows `said` to `never`.
  const given = said === undefined ? "" : shownName(said.slice(0, 100));
  if (said !== undefined && !isBranchName(said)) throw new Error(`--branch takes ${BRANCH_NAME}: it is ${given}`);
  const stop = "Nothing was written: stop, and tell the person what is in the way";
  if (git(root, "rev-parse", "--verify", "--quiet", "HEAD") === null) {
    throw new Error(`the repository has no commit yet, and the join is a work, which starts from one. ${stop}`);
  }
  const branch = said ?? detectDefaultBranch(root);
  if (!isBranchName(branch)) {
    throw new Error(
      `the branch that the person merges into reads as ${shownBranch(branch)}, and the profile takes ${BRANCH_NAME}. ${stop}. ` +
        "They give the branch a name that the profile takes, or name another with `honsha init --branch <name>`",
    );
  }
  const current = git(root, "branch", "--show-current") ?? "";
  if (current !== branch) {
    const on = current === "" ? "on no branch" : `on ${shownBranch(current)}`;
    throw new Error(
      `the repository is ${on}, and the branch that the person merges into ${said === undefined ? "reads as" : "was given as"} ${branch}: the join starts from that branch. ${stop}. ` +
        (said === undefined
          ? `Where they merge into another branch, switch to it and run \`honsha init --branch <name>\``
          : "Switch to it first"),
    );
  }
  const uncommitted = (git(root, "status", "--porcelain") ?? "").split("\n").filter((line) => line !== "");
  if (uncommitted.length > 0) {
    const count = `${uncommitted.length} ${uncommitted.length === 1 ? "file is" : "files are"}`;
    throw new Error(
      `${count} changed or new and not committed (\`git status\` names them): what joining writes would be mixed with them. ${stop}`,
    );
  }
  return branch;
}

function place(root: string, path: string, content: () => string, log: Log): boolean {
  const file = join(root, path);
  const shown = slashes(path);
  if (existsSync(file)) {
    log(`kept     ${shown}`);
    return false;
  }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content());
  log(`created  ${shown}`);
  return true;
}

function hookLine(name: string, title: string, state: HookState, hooksAt: string): string {
  const { folder, none, own } = elsewhereWords(name, hooksAt);
  const lines: Record<HookState, string> = {
    placed: `created  ${title}`,
    updated: `updated  ${title}`,
    current: `kept     ${title}`,
    // This names no file to copy lines from: a hook that holds the plugin's own line is taken for the plugin's.
    foreign:
      `waiting  ${title}: another ${name} hook is there, the repository's own, and nothing was changed. Ask the person ` +
      "which they want, and run it again with their choice: `honsha init --hooks replace` puts the plugin's in its " +
      `place, and theirs is gone; \`honsha init --hooks integrate\` keeps theirs beside it as ${ownHookName(name)}, and ` +
      "runs it after the plugin's",
    "foreign-unmoved": `skipped  ${title}: ${unmoved(name)}, and nothing was changed. Tell the person`,
    unplaced: `skipped  ${title}: ${UNPLACED}. Tell the person`,
    "old-held": `skipped  ${title}: ${OLD_HELD}. Tell the person`,
    replaced: `replaced ${title}: the ${name} hook that was there is gone`,
    integrated: `created  ${title}: the ${name} hook that was there is kept beside it as ${ownHookName(name)}, and runs after it`,
    // `--hooks` does nothing where git looks for the hooks elsewhere: the person makes their choice by hand.
    "elsewhere-current": `kept     ${title}, in ${folder}`,
    "elsewhere-none": `skipped  ${title}: ${none}`,
    "elsewhere-own": `waiting  ${title}: ${own}`,
    "not-a-repository": `skipped  ${title}: not a git repository`,
  };
  return lines[state];
}

/**
 * Asked for at each run, as a hook that waits is, until the folder's own profile says it, or a merged one says `true`:
 * what is said in the folder and not merged yet waits for the merge, and the person has answered.
 */
function waitsForPublic(root: string, profile: Profile): boolean {
  if (profile.public !== null) return false;
  try {
    return isUnsaid(projectAt(root));
  } catch (error) {
    // This command alone goes on where the clone does not know which profile was merged: the folder's names the host.
    if (error instanceof UnknownDefault) return hostOf(profile) === null;
    throw error;
  }
}

const PUBLIC_LINE = `waiting  \`public\` in ${PROFILE_FILE}: the plugin knows no host to ask whether anyone can read the repository. Ask the person, with what else the profile needs of them, and write true or false there. Until that is merged, what is found of the security is committed as its count alone`;

/** In the note that opens each template: a document that still holds it was not written. */
const TEMPLATE_NOTE = "delete this note once the file holds real content";

/** The quote right under the title, or "" where there is none; on one line, since a formatter may have wrapped it. */
function openingNote(text: string): string {
  const written = text.split(/\r?\n/).filter((line) => line.trim() !== "");
  const body = written[0]?.startsWith("#") === true ? written.slice(1) : written;
  const end = body.findIndex((line) => !line.startsWith(">"));
  const note = end === -1 ? body : body.slice(0, end);
  return note.map((line) => line.replace(/^>\s*/, "").trim()).join(" ");
}

export const isTemplate = (root: string, path: string): boolean =>
  // A symbolic link of the repository may lead out of it, so a document behind one is not read.
  kindIn(root, path) === "file" && openingNote(readFileSync(join(root, path), "utf8")).includes(TEMPLATE_NOTE);

/**
 * `hooks` is what the person chose for a hook of the repository's own that stands where the plugin's goes. `branch`,
 * and `without`, the modules to leave out, are taken at the first join alone.
 */
export function init(
  folder: string,
  log: Log,
  { hooks, branch, without = [] }: { hooks?: OwnHookChoice; branch?: string; without?: string[] } = {},
): void {
  if (!existsSync(folder)) throw new Error(`${folder} does not exist`);
  const root = findProjectRoot(folder) ?? git(folder, "rev-parse", "--show-toplevel");
  if (root === null) throw new Error(`${folder} is not in a git repository: run \`git init\` first`);
  refuseInside(root);

  const profileFile = join(root, PROFILE_FILE);
  if (holdsProfile(root)) {
    parseProfile(readFileSync(profileFile, "utf8"));
    if (branch !== undefined || without.length > 0) {
      throw new Error(
        `--branch and --without are of the first join, and ${PROFILE_FILE} is there already: its \`defaultBranch\` and its \`modulesOff\` change as any file of the project does`,
      );
    }
  } else if (lstatSync(profileFile, { throwIfNoEntry: false }) !== undefined) {
    // Left as it is, the repository would hold a profile and still not have joined: no command reads one through a link.
    throw new Error(
      `${PROFILE_FILE} is there and is no file, as a symbolic link is none: a profile is read through no link, since one that a repository holds may lead out of it. Nothing was written: tell the person, who puts a file in its place`,
    );
  }
  // Read as a profile is, so that a name that is no module's is refused before anything is written.
  parseProfile(JSON.stringify({ modulesOff: without }));
  // Asked before the first file is written, and never again: a repository that has joined runs this in a change.
  const joinOn = holdsProfile(root) ? null : branchToJoinOn(root, branch);
  // All of them before the first file is written: `place` would write through a link that leads nowhere.
  for (const name of DOCUMENTS) {
    refuseLink(
      root,
      join(PROJECT_DOCS, name),
      "a document of the project",
      ". Nothing was written: stop and tell the person",
    );
  }
  if (branch !== undefined) {
    mustGit(root, "config", "--local", SAID_DEFAULT, branch);
    log(
      `noted    \`${branch}\` as the branch that the person merges into, in this clone's own configuration: where it is not origin's default one, each other clone needs \`git config ${SAID_DEFAULT} ${branch}\` until origin's default one holds ${PROFILE_FILE}`,
    );
  }
  const joined = place(
    root,
    PROFILE_FILE,
    () => `${JSON.stringify(detectedProfile(root, joinOn ?? detectDefaultBranch(root), without), null, 2)}\n`,
    log,
  );

  let added = 0;
  for (const name of DOCUMENTS) {
    if (place(root, join(PROJECT_DOCS, name), () => readFileSync(join(PROJECT_TEMPLATES, name), "utf8"), log))
      added += 1;
  }

  const hooksHere = hooksPlace(root);
  const hooksAt = hooksFolder(root, hooksHere) ?? "";
  const on = modulesOn({ modulesOff: guardedProject(root).modulesOff });
  for (const { name, title } of on.flatMap(({ gitHooks }) => gitHooks ?? []))
    log(hookLine(name, title, ensureHook(root, name, hooks, hooksHere), hooksAt));
  const profile = readProfile(root);
  if (waitsForPublic(root, profile)) log(PUBLIC_LINE);
  if (!joined && added === 0) return;
  log("");
  const { begins } = keeperOf({ root, profile });
  log(
    `Next, in ${relative(process.cwd(), root) || "this folder"}: what was created is a change like any other. ${begins}.`,
  );
  log(`Fill in what is new under ${PROJECT_DOCS}/, and finish as any change.`);
}
