// The other branches, here and on origin, and which files the merge of each would change on the default one: what a work
// asks before it changes a file that two works cannot change at once.

import { askingOrigin, attributesPassedOver, gitValue, mustDiffNames, mustGit, tryGit } from "../../base/git.ts";
import { asData, inParts } from "../../base/text.ts";

export interface OtherBranch {
  /** Where it is: `here`, `on origin`, or both. */
  places: string[];
  /** The files that its merge would change on the default branch, each by the path that it has there. */
  files: Set<string>;
  /** Those of them that git could not join by itself. */
  conflicts: Set<string>;
  /** Why git could not say what the merge changes, as it is shown: git's words as data. Null where it could. */
  unknown: string | null;
}

interface Tip {
  name: string;
  commit: string;
}

const ORIGIN = "refs/remotes/origin/";

/**
 * Each line is a commit, one space or tab, and a ref. The name is taken as git holds it: a sign that git allows there
 * can pass for a space.
 */
function tipsOf(listed: string, under: string): Tip[] {
  return listed.split("\n").flatMap((line) => {
    const end = line.search(/[ \t]/);
    const ref = line.slice(end + 1);
    return end > 0 && ref.startsWith(under) ? [{ name: ref.slice(under.length), commit: line.slice(0, end) }] : [];
  });
}

/**
 * The names go back to git as words of a command, where one with a colon would say where to write here: one that no
 * branch can have is passed over.
 */
export const originTips = (listed: string): Tip[] =>
  tipsOf(listed, "refs/heads/").filter(({ name }) => !/[:*?[\\^~\s]/.test(name));

function tipsUnder(root: string, folder: string): Tip[] {
  const listed = gitValue(root, "for-each-ref", "--format=%(objectname) %(refname)", folder);
  if (listed === null) throw new Error(`git could not list the branches under ${folder}`);
  return tipsOf(listed, folder);
}

/**
 * Origin's branches as they are now, with their commits brought here, or null where origin does not answer. No ref of
 * origin's moves but the default branch's, so that one that `honsha work clear` cleared here does not come back.
 */
export function askOrigin(root: string, defaultBranch: string): Tip[] | null {
  if (!askingOrigin(root, ["fetch", "--quiet", "origin", defaultBranch]).ok) return null;
  const listed = askingOrigin(root, ["ls-remote", "--heads", "origin"]);
  if (!listed.ok) return null;
  const tips = originTips(listed.stdout);
  const here = new Set(
    inParts(tips.map(({ commit }) => commit)).flatMap((part) =>
      mustGit(root, "rev-list", "--no-walk", "--ignore-missing", ...part).split("\n"),
    ),
  );
  const lacking = tips.filter(({ commit }) => !here.has(commit)).map(({ name }) => `refs/heads/${name}`);
  for (const part of inParts(lacking)) {
    if (!askingOrigin(root, ["fetch", "--quiet", "--no-tags", "--no-prune", "--refmap=", "origin", ...part]).ok)
      return null;
  }
  return tips;
}

/** Origin's branches as the last fetch left them here. */
export function keptOfOrigin(root: string): Tip[] {
  return tipsUnder(root, ORIGIN).filter(({ name }) => name !== "HEAD");
}

const SHALLOW = "this clone is shallow, and does not hold where the branch parted: `git fetch --unshallow`";

/** What git says of a merge that it made or that has conflicts: the tree that comes of it, then the files in conflict. */
const MERGED = /^[0-9a-f]{40,}\0/;

/**
 * What the merge of `commit` into the default branch, `held`, would change there, or null where the two share no
 * commit. Git touches no ref, index or file of the folder for it, and passes over the repository's attributes, since
 * one can name a program that merges a file.
 */
function mergeOf(root: string, attributes: string, held: string, commit: string): Omit<OtherBranch, "places"> | null {
  const options = ["--write-tree", "-z", "--name-only", "--no-messages"];
  const { output } = tryGit(root, `--attr-source=${attributes}`, "merge-tree", ...options, held, commit);
  if (!MERGED.test(output)) {
    const shared = tryGit(root, "merge-base", held, commit);
    // Git ends with an error and says nothing where there is none.
    if (shared.ok || shared.output !== "") throw new Error(output);
    if (mustGit(root, "rev-parse", "--is-shallow-repository") === "false") return null;
    return { files: new Set(), conflicts: new Set(), unknown: SHALLOW };
  }
  // Each name ends with NUL, and what follows the last one is a warning of git's.
  const [tree = "", ...conflicts] = output.split("\0").slice(0, -1);
  // A file that git cannot join, as a binary one, is in conflict and stays in the tree as the default branch has it.
  const files = new Set([...mustDiffNames(root, "--name-only", "--no-renames", held, tree), ...conflicts]);
  return { files, conflicts: new Set(conflicts), unknown: null };
}

/**
 * A branch that was merged changes nothing any more, by a squash too: git takes once the change that both sides made.
 * Where the same lines changed again since a squash they are in conflict, and the branch is named until it is deleted:
 * the person took that limit, and `conflicts` lets the reader see it.
 */
export function branchesThatChange(
  root: string,
  held: string,
  ofOrigin: Tip[],
  passedOver: string[],
  wanted: (file: string) => boolean,
): Map<string, OtherBranch> {
  const attributes = attributesPassedOver(root);
  if (attributes === null) throw new Error("git is older than 2.41: `honsha doctor` says how to update it");
  const found = new Map<string, OtherBranch>();
  const asked = new Map<string, Omit<OtherBranch, "places"> | null>();
  const ask = (commit: string): Omit<OtherBranch, "places"> | null => {
    try {
      return mergeOf(root, attributes, held, commit);
    } catch (error) {
      // Whoever pushes a branch chooses what is in it: one that git cannot merge is named, and stops no other.
      const [why = ""] = (error instanceof Error ? error.message : String(error)).split("\n");
      return { files: new Set(), conflicts: new Set(), unknown: asData(why) };
    }
  };
  const here = tipsUnder(root, "refs/heads/");
  for (const [place, tips] of [["here", here] as const, ["on origin", ofOrigin] as const]) {
    for (const { name, commit } of tips) {
      if (passedOver.includes(name)) continue;
      const merge = asked.has(commit) ? asked.get(commit) : ask(commit);
      asked.set(commit, merge ?? null);
      if (!merge) continue;
      const files = [...merge.files].filter(wanted);
      if (files.length === 0 && merge.unknown === null) continue;
      const known = found.get(name) ?? { places: [], files: new Set(), conflicts: new Set(), unknown: null };
      known.places.push(place);
      for (const file of files) {
        known.files.add(file);
        if (merge.conflicts.has(file)) known.conflicts.add(file);
      }
      known.unknown ??= merge.unknown;
      found.set(name, known);
    }
  }
  return found;
}
