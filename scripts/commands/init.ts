// `honsha init`: makes a repository join. It writes only what is missing, so it is safe to run again, and it is also
// how a project receives a document that a later version of the plugin adds.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { git } from "../lib/git.ts";
import { PLUGIN_ROOT, PROFILE_FILE } from "../lib/paths.ts";
import { ensurePrePush, PRE_PUSH_TEMPLATE, type GuardState } from "../lib/pre-push.ts";
import { defaultProfile, parseProfile, type Profile, type Provider } from "../lib/profile.ts";

const PROJECT_TEMPLATES = join(PLUGIN_ROOT, "templates", "project");
const PROJECT_DOCS = "docs/project";

type Log = (line: string) => void;

function detectDefaultBranch(root: string): string {
  const remoteHead = git(root, "symbolic-ref", "--short", "refs/remotes/origin/HEAD");
  if (remoteHead) return remoteHead.replace(/^origin\//, "");
  for (const usual of ["main", "master"]) {
    if (git(root, "rev-parse", "--verify", "--quiet", `refs/heads/${usual}`) !== null) return usual;
  }
  return git(root, "branch", "--show-current") || defaultProfile().defaultBranch;
}

function detectProvider(root: string): Provider {
  const address = git(root, "remote", "get-url", "origin");
  if (!address) return "none";
  return /github\.com[:/]/.test(address) ? "github" : "other";
}

/** The packs that the files at the project's root show. The person corrects the list in the profile where it is wrong. */
function detectPacks(root: string): string[] {
  const manifest = join(root, "package.json");
  const node = existsSync(manifest);
  const typescript =
    existsSync(join(root, "tsconfig.json")) || (node && /"typescript"\s*:/.test(readFileSync(manifest, "utf8")));
  return [...(typescript ? ["typescript"] : []), ...(node ? ["node"] : [])];
}

function detectedProfile(root: string): Profile {
  return {
    ...defaultProfile(),
    defaultBranch: detectDefaultBranch(root),
    provider: detectProvider(root),
    packs: detectPacks(root),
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

const GUARD_LINES: Record<GuardState, string> = {
  placed: "created  the pre-push guard",
  updated: "updated  the pre-push guard",
  current: "kept     the pre-push guard",
  foreign: `skipped  the pre-push guard: another pre-push hook is there. Add to it the lines of ${PRE_PUSH_TEMPLATE}`,
  "hooks-path": `skipped  the pre-push guard: core.hooksPath is set. Add a pre-push hook there with the lines of ${PRE_PUSH_TEMPLATE}`,
  "not-a-repository": "skipped  the pre-push guard: not a git repository",
};

export function init(folder: string, log: Log): void {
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

  log(GUARD_LINES[ensurePrePush(root)]);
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
