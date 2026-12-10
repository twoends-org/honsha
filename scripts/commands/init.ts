// `honsha init`: makes a repository join. It writes only what is missing, so it is safe to run again, and it is also
// how a project receives a document that a later version of the plugin adds.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { git, hasBranch } from "../lib/git.ts";
import { isGitHub } from "../lib/host.ts";
import { PLUGIN_ROOT, PROFILE_FILE } from "../lib/paths.ts";
import {
  ensureHook,
  HOOKS,
  hookTemplate,
  type HookName,
  type HookState,
  type OwnHookChoice,
  ownHookName,
} from "../lib/git-hooks.ts";
import { defaultProfile, parseProfile, type Profile, type Provider } from "../lib/profile.ts";

const PROJECT_TEMPLATES = join(PLUGIN_ROOT, "templates", "project");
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

function detectProvider(root: string): Provider {
  const address = git(root, "remote", "get-url", "origin");
  if (!address) return "none";
  // A GitHub Enterprise server whose name does not say what it is reads as another host: the person corrects it.
  return isGitHub(address) ? "github" : "other";
}

function detectedProfile(root: string): Profile {
  return {
    ...defaultProfile(),
    defaultBranch: detectDefaultBranch(root),
    provider: detectProvider(root),
  };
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

function hookLine(name: HookName, title: string, state: HookState): string {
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
    replaced: `replaced ${title}: the ${name} hook that was there is gone`,
    integrated: `created  ${title}: the ${name} hook that was there is kept beside it as ${ownHookName(name)}, and runs after it`,
    "hooks-path": `skipped  ${title}: core.hooksPath is set. Add a ${name} hook there with the lines of ${hookTemplate(name)}`,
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
 * The project's documents that are still their templates, as paths from the root: `honsha work check` closes no work
 * while there is one. It reads the note that opens a document, and nothing else: what a written document says is for
 * the person and the reviewers.
 */
export function templateDocuments(root: string): string[] {
  return readdirSync(PROJECT_TEMPLATES)
    .toSorted()
    .map((name) => `${PROJECT_DOCS}/${name}`)
    .filter((path) => existsSync(join(root, path)))
    .filter((path) => openingNote(readFileSync(join(root, path), "utf8")).includes(TEMPLATE_NOTE));
}

/** `hooks` is what the person chose for a git hook of the repository's own that is where one of the plugin's goes. */
export function init(folder: string, log: Log, hooks?: OwnHookChoice): void {
  if (!existsSync(folder)) throw new Error(`${folder} does not exist`);
  const root = git(folder, "rev-parse", "--show-toplevel");
  if (root === null) throw new Error(`${folder} is not in a git repository: run \`git init\` first`);

  const profileFile = join(root, PROFILE_FILE);
  if (existsSync(profileFile)) parseProfile(readFileSync(profileFile, "utf8"));
  const joined = place(root, PROFILE_FILE, () => `${JSON.stringify(detectedProfile(root), null, 2)}\n`, log);

  let added = 0;
  for (const name of readdirSync(PROJECT_TEMPLATES).toSorted()) {
    if (place(root, join(PROJECT_DOCS, name), () => readFileSync(join(PROJECT_TEMPLATES, name), "utf8"), log))
      added += 1;
  }

  for (const { name, title } of HOOKS) log(hookLine(name, title, ensureHook(root, name, hooks)));
  if (!joined && added === 0) return;
  // From here on the project's files change in a work alone, and what was just written is the first one's change.
  log("");
  log(
    `Next, in ${relative(process.cwd(), root) || "this folder"}: what was created is the change of a work of the quick lane.`,
  );
  if (joined) {
    log(
      "Open it with `honsha work new join-honsha --lane quick`; in it, set `verify` in the profile to the commands that",
    );
    log(`check the project, fill ${PROJECT_DOCS}/ in, and finish as any work.`);
  } else {
    log(`Open one where none is open, fill in what is new under ${PROJECT_DOCS}/, and finish as any work.`);
  }
}
