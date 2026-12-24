// `honsha init`: makes a repository join. It writes only what is missing, so it is safe to run again, and it is also
// how a project receives a document that a later version of the plugin adds. The first time, when it writes the
// profile, it refuses a repository that the join's work could not start from.

import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { kindIn, refuseLink } from "../../base/files.ts";
import {
  elsewhereWords,
  ensureHook,
  hooksFolder,
  hooksPass,
  hooksPlace,
  type HookState,
  OLD_HELD,
  type OwnHookChoice,
  ownHookName,
  shownTemplate,
  unmoved,
  UNPLACED,
} from "../../base/git-hooks.ts";
import { git, hasBranch } from "../../base/git.ts";
import { hosts } from "../../base/host.ts";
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
import { guardedProject } from "../../base/project.ts";
import { modulesOn } from "../../base/registry.ts";
import { shownName } from "../../base/text.ts";

const PROJECT_TEMPLATES = join(import.meta.dirname, "documents");
const PROJECT_DOCS = "docs/project";

type Log = (line: string) => void;

function detectDefaultBranch(root: string): string {
  const remoteHead = git(root, "symbolic-ref", "--short", "refs/remotes/origin/HEAD");
  if (remoteHead) return remoteHead.replace(/^origin\//, "");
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
 * The branch that the person merges into, for a repository that joins, or the error that says what is in the way of
 * the join: what `honsha init` writes is the change of the repository's first work, which starts from a commit of that
 * branch and holds nothing else. `said` is the branch that the person named, where the one that is detected is not
 * theirs. The branch's name is held to the profile's own rule, whoever gave it: git takes names that the profile
 * refuses, and a profile written with one would be refused by every command after the join.
 */
function branchToJoinOn(root: string, said: string | undefined): string {
  // Shown first: past the rule, the type knows the name for none.
  const given = said === undefined ? "" : shownName(said.slice(0, 100));
  if (said !== undefined && !isBranchName(said)) throw new Error(`--branch takes ${BRANCH_NAME}: it is ${given}`);
  const stop = "Nothing was written: stop, and tell the person what is in the way";
  if (git(root, "rev-parse", "--verify", "--quiet", "HEAD") === null) {
    throw new Error(`the repository has no commit yet, and the join is a work, which starts from one. ${stop}`);
  }
  const branch = said ?? detectDefaultBranch(root);
  if (!isBranchName(branch)) {
    throw new Error(
      `the branch that the person merges into reads as ${shownName(branch)}, and the profile takes ${BRANCH_NAME}. ${stop}. ` +
        "They give the branch a name that the profile takes, or name another with `honsha init --branch <name>`",
    );
  }
  const current = git(root, "branch", "--show-current") ?? "";
  if (current !== branch) {
    const on = current === "" ? "on no branch" : `on ${current}`;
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

/** Writes a file that is missing, and leaves alone one that is there: what a project has written is its own. Says whether it wrote. */
function place(root: string, path: string, content: () => string, log: Log): boolean {
  const file = join(root, path);
  const shown = path.replaceAll("\\", "/");
  if (existsSync(file)) {
    log(`kept     ${shown}`);
    return false;
  }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content());
  log(`created  ${shown}`);
  return true;
}

/**
 * `where` is where git looks for the hooks, which the lines of a folder that `core.hooksPath` names show as a name is
 * shown, on one line whatever it holds; it is empty where the value is.
 */
function hookLine(name: string, title: string, state: HookState, where: string): string {
  const { folder, looks, off, unread, chmod } = elsewhereWords(name, where);
  const mode = `where git tracks the folder give it git's mode with ${chmod}`;
  const t = shownTemplate(name);
  const lines: Record<HookState, string> = {
    placed: `created  ${title}`,
    updated: `updated  ${title}`,
    current: `kept     ${title}`,
    // No file is named whose lines to copy: a hook that holds the plugin's own line is taken for the plugin's.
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
    // Where git looks for the hooks elsewhere, `--hooks` acts not: what the person chooses is made by hand.
    "elsewhere-current": `kept     ${title}, in \`${folder}\``,
    "elsewhere-old": `skipped  ${title}: \`${folder}/${name}\` is a copy of the plugin's hook that is not its text of today, or that git cannot run. Copy \`${t}\` over it as a file that can be run, and ${mode}`,
    "elsewhere-none": `skipped  ${title}: ${looks}, where the plugin writes nothing. Copy \`${t}\` there as ${name}, a file that can be run, once, and ${mode}: \`honsha doctor\` says when the copy is old`,
    "elsewhere-own":
      `waiting  ${title}: ${looks}, and a ${name} hook that is not the plugin's is there; \`--hooks\` acts not there. ` +
      `Ask the person which they want, made by hand in that folder: theirs renamed \`${ownHookName(name)}\` and \`${t}\` ` +
      `copied as \`${name}\`, a file that can be run, which runs theirs after itself; \`${t}\` copied over theirs; or ` +
      "theirs left, where it runs the plugin's by itself",
    "elsewhere-unread": `skipped  ${title}: ${unread}. Tell the person`,
    "elsewhere-off": `skipped  ${title}: ${off}. Where git looks for them is the person's to say`,
    "not-a-repository": `skipped  ${title}: not a git repository`,
  };
  return lines[state];
}

/** What the note that opens each template says of itself: a document that still holds it was not written. */
const TEMPLATE_NOTE = "delete this note once the file holds real content";

/**
 * The quote that opens a document, right under its title, on one line: the note of a template, however a formatter
 * has wrapped it. Nothing where the document opens with something else.
 */
function openingNote(text: string): string {
  const written = text.split(/\r?\n/).filter((line) => line.trim() !== "");
  const body = written[0]?.startsWith("#") === true ? written.slice(1) : written;
  const end = body.findIndex((line) => !line.startsWith(">"));
  const note = end === -1 ? body : body.slice(0, end);
  return note.map((line) => line.replace(/^>\s*/, "").trim()).join(" ");
}

/**
 * The project's documents that are still their templates, one line each: no change ends while there is one. It reads the note that opens a document, and nothing else: what a written document says is for
 * the person and the reviewers.
 */
export function templateProblems(root: string): string[] {
  return (
    readdirSync(PROJECT_TEMPLATES)
      .toSorted()
      .map((name) => `${PROJECT_DOCS}/${name}`)
      // Through no symbolic link, which a repository may hold and which may lead out of it: such a document is not read.
      .filter((path) => kindIn(root, path) === "file")
      .filter((path) => openingNote(readFileSync(join(root, path), "utf8")).includes(TEMPLATE_NOTE))
      .map(
        (path) => `${path} is still its template: write what holds of this project, and delete the note that opens it`,
      )
  );
}

/**
 * `hooks` is what the person chose for a git hook of the repository's own that is where one of the plugin's goes. `branch` is the branch that they merge
 * into, where they named it, and `without` the modules that they leave out: both are taken at the first join alone, when
 * the profile is written.
 */
export function init(
  folder: string,
  log: Log,
  { hooks, branch, without = [] }: { hooks?: OwnHookChoice; branch?: string; without?: string[] } = {},
): void {
  if (!existsSync(folder)) throw new Error(`${folder} does not exist`);
  // A project that has joined may be a folder inside its repository; one that joins is the whole repository.
  const root = findProjectRoot(folder) ?? git(folder, "rev-parse", "--show-toplevel");
  if (root === null) throw new Error(`${folder} is not in a git repository: run \`git init\` first`);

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
  // Asked of every document before the first file is written: `place` then finds a file, or nothing, and no link.
  const documents = readdirSync(PROJECT_TEMPLATES).toSorted();
  for (const name of documents) {
    refuseLink(
      root,
      join(PROJECT_DOCS, name),
      "a document of the project",
      ". Nothing was written: stop and tell the person",
    );
  }
  const joined = place(
    root,
    PROFILE_FILE,
    () => `${JSON.stringify(detectedProfile(root, joinOn ?? detectDefaultBranch(root), without), null, 2)}\n`,
    log,
  );

  let added = 0;
  for (const name of documents) {
    if (place(root, join(PROJECT_DOCS, name), () => readFileSync(join(PROJECT_TEMPLATES, name), "utf8"), log))
      added += 1;
  }

  const hooksHere = hooksPlace(root);
  const hooksAt = hooksFolder(root, hooksHere) ?? "";
  const on = modulesOn({ modulesOff: guardedProject(root).modulesOff });
  const pass = hooksPass(root);
  if (pass !== null) log(pass);
  for (const { name, title } of pass === null ? on.flatMap(({ gitHooks }) => gitHooks ?? []) : [])
    log(hookLine(name, title, ensureHook(root, name, hooks, hooksHere), hooksAt));
  if (!joined && added === 0) return;
  // From here on the project's files change as the project says, and what was just written is the first change.
  log("");
  const { begins } = keeperOf({ root, profile: readProfile(root) });
  log(
    `Next, in ${relative(process.cwd(), root) || "this folder"}: what was created is a change like any other. ${begins}.`,
  );
  if (joined) log("In it, set `verify` in the profile to the commands that check the project.");
  log(`Fill in what is new under ${PROJECT_DOCS}/, and finish as any change.`);
}
