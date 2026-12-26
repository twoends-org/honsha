// How a change begins and ends in a project: the module that keeps them says it, and where none is on a change is the
// commits of a branch that the default one, as origin has it, does not hold. What the person asked of it is then what
// the session wrote down with `writeRequest`.

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Base } from "./change.ts";
import { git, mustGit } from "./git.ts";
import type { Asked, Keeper, OwnChange } from "./module.ts";
import { stateFolder, type Project } from "./project.ts";
import { modulesOn } from "./registry.ts";

export const keeperOf = ({ profile }: Project): Keeper =>
  modulesOn(profile).find((module) => module.keeper !== undefined)?.keeper ?? plain;

/** Whether a module keeps the project's changes, or the plain way stands for it. */
export const isKept = ({ profile }: Project): boolean => modulesOn(profile).some(({ keeper }) => keeper !== undefined);

/**
 * The start of a change that no module keeps. Whatever the local default branch holds that origin's does not is a part
 * of the change: nobody read it yet.
 */
function startOf({ root, profile: { defaultBranch } }: Project): Base {
  const published = `refs/remotes/origin/${defaultBranch}`;
  const isThere = git(root, "rev-parse", "--verify", "--quiet", published) !== null;
  const commit = git(root, "merge-base", "HEAD", isThere ? published : `refs/heads/${defaultBranch}`);
  return { commit, branch: isThere ? `origin/${defaultBranch}` : defaultBranch, line: null };
}

/**
 * The commit that the change was begun on: the one before the first of its own. It stays where it is when the default
 * branch is brought in, which moves the base alone, and is another once what the branch held went out. The host may put
 * it on the default branch as commits of its own: a merge of that branch that leaves nothing but what it holds says so,
 * and what comes after the merge is the next change.
 */
function begunOn(root: string, base: string | null): string | null {
  if (base === null) return null;
  const merges = (git(root, "log", "--first-parent", "--merges", "--format=%H %T %P", "HEAD", `^${base}`) ?? "").split(
    "\n",
  );
  for (const line of merges) {
    const [merge = "", tree = "", , broughtIn = ""] = line.split(" ");
    if (merge === "" || git(root, "rev-parse", `${broughtIn}^{tree}`) !== tree) continue;
    if (git(root, "merge-base", "--is-ancestor", broughtIn, base) !== null) return merge;
  }
  const [first = ""] = (git(root, "rev-list", "--first-parent", "--reverse", "HEAD", `^${base}`) ?? "").split("\n");
  return first === "" ? base : (git(root, "rev-parse", "--verify", "--quiet", `${first}^1`) ?? base);
}

/**
 * The name of the branch's change. The commit that it was begun on is a part of it: a branch that goes on after its
 * change went out holds another one, and what was written of the one before is not read again.
 */
function nameHere(project: Project): string {
  const branch = git(project.root, "branch", "--show-current") ?? "";
  const commit = begunOn(project.root, startOf(project).commit);
  return `${branch.replaceAll(/[^A-Za-z0-9._-]/g, "-") || "no-branch"}-${commit?.slice(0, 12) ?? "whole"}`;
}

/** The base of the change, or the error that says why it has none. */
function baseHere(project: Project): { commit: string; branch: string } {
  const { defaultBranch } = project.profile;
  const { commit, branch } = startOf(project);
  if (commit === null) throw new Error(`${defaultBranch} is not a branch here, so a change has no base`);
  if (branch === defaultBranch && git(project.root, "branch", "--show-current") === defaultBranch)
    throw new Error(
      `a change on ${defaultBranch} is read from origin/${defaultBranch}, which is not here: make it on a branch of its own, begun before its first commit`,
    );
  return { commit, branch };
}

const requestFile = (project: Project): string => join(stateFolder(project.root), "request", `${nameHere(project)}.md`);

/** Writes down what the person asked of the change that is under way, over what was written of it before. */
export function writeRequest(project: Project, text: string): void {
  baseHere(project);
  const file = requestFile(project);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${text.replaceAll("\r\n", "\n").trim()}\n`);
}

const NO_REQUEST =
  "the reviewers read a change against what the person asked, and nothing says it of this one: write it down " +
  "with `honsha review ask`, which takes it on stdin, whole, under a line that names the change, with what must hold at the end as a numbered list. What " +
  "was written before the branch moved, with no commit of its own yet, or was rebased is written again";

/** Where the name of a change that a command of the plugin is making stands, until it is committed. */
const ownFile = (root: string, slug: string): string => join(stateFolder(root), `own-${slug}`);

/** The commit that such a change is of is a part of its name. */
const ownName = (root: string, slug: string): string => `${slug}-${mustGit(root, "rev-parse", "--short=12", "HEAD")}`;

function ownOf(root: string, slug: string, name: string): OwnChange {
  return {
    name,
    account: [],
    ended: false,
    commit(files, message) {
      mustGit(root, "add", "--", ...files);
      // Reports that say what the ones before said, word for word, leave nothing to commit.
      if (mustGit(root, "status", "--porcelain", "--", ...files) !== "")
        mustGit(root, "commit", "--message", message, "--", ...files);
      rmSync(ownFile(root, slug), { force: true });
    },
    next: "wait for the person's yes, then have the commit published as the project publishes a change",
  };
}

const plain: Keeper = {
  open: (project) => ({ name: nameHere(project), account: [], ended: false }),
  asked(project: Project): Asked {
    const { commit, branch } = baseHere(project);
    const file = requestFile(project);
    if (!existsSync(file)) throw new Error(NO_REQUEST);
    const request = readFileSync(file, "utf8").trim();
    return {
      change: { name: nameHere(project), base: commit, baseBranch: branch, account: [] },
      sections: [["Request", request]],
      criteria: request.split("\n"),
      since: null,
      readByAll: null,
      unreviewed: null,
    };
  },
  ownOpen({ root }, slug) {
    const file = ownFile(root, slug);
    const name = existsSync(file) ? readFileSync(file, "utf8").trim() : null;
    // One that was left unfinished is not taken up again on another commit: what it measured is of the old one.
    return name === ownName(root, slug) ? ownOf(root, slug, name) : null;
  },
  isOwn: (project, slug) => plain.ownOpen(project, slug) !== null,
  start: startOf,
  own({ root }, { slug }) {
    const name = ownName(root, slug);
    mkdirSync(stateFolder(root), { recursive: true });
    writeFileSync(ownFile(root, slug), `${name}\n`);
    return ownOf(root, slug, name);
  },
  begins:
    "A change is made on a branch of its own, begun before its first commit, or on the default branch where the project publishes from there and origin holds it",
  passed:
    "Have the change go out as the project says: by `honsha publish`, or where that refuses by a branch, which the person merges. A branch sends each commit out as it is, so it is reviewed on the branch.",
  elsewhere: "a change of its own",
};
