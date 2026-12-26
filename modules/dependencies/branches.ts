// The other branches, here and on origin, and which files the merge of each would change on the default one: what a work
// asks before it changes a file that two works cannot change at once.

import { askingOrigin, attributesPassedOver, gitValue, mustDiffNames, mustGit, tryGit } from "../../base/git.ts";

export interface OtherBranch {
  /** Where it is: `here`, `on origin`, or both. */
  places: string[];
  /** The files that its merge would change on the default branch, each by the path that it has there. */
  files: Set<string>;
  /** Those of them that git could not join by itself. */
  conflicts: Set<string>;
  /** Why git could not say what the merge changes, or null where it could. */
  unknown: string | null;
}

interface Tip {
  name: string;
  commit: string;
}

const ORIGIN = "refs/remotes/origin/";

/** How many signs of names or commits one git is given: a line of a command has an end, and Windows's comes first. */
const MOST_SIGNS = 8000;

/** These words in as many parts as it takes for each to fit the line of one command. */
function inParts(words: string[]): string[][] {
  const parts: string[][] = [];
  let left = 0;
  for (const word of words) {
    const last = parts.at(-1);
    if (last === undefined || word.length > left) {
      parts.push([word]);
      left = MOST_SIGNS;
    } else last.push(word);
    left -= word.length + 1;
  }
  return parts;
}

/**
 * The tips that git lists, a line for each: the commit, one space or tab, and the ref, which gives the branch's name
 * less what `under` says. The name is taken as git holds it: a sign that it allows there can pass for a space.
 */
function tipsOf(listed: string, under: string): Tip[] {
  return listed.split("\n").flatMap((line) => {
    const end = line.search(/[ \t]/);
    const ref = line.slice(end + 1);
    return end > 0 && ref.startsWith(under) ? [{ name: ref.slice(under.length), commit: line.slice(0, end) }] : [];
  });
}

/**
 * The branches that origin lists. Their names go back to git as words of a command: one that no branch can have, as
 * with a colon, would say where to write here, and is passed over.
 */
export const originTips = (listed: string): Tip[] =>
  tipsOf(listed, "refs/heads/").filter(({ name }) => !/[:*?[\\^~\s]/.test(name));

/** The branches that this clone holds under a folder of refs. */
function tipsUnder(root: string, folder: string): Tip[] {
  const listed = gitValue(root, "for-each-ref", "--format=%(objectname) %(refname)", folder);
  if (listed === null) throw new Error(`git could not list the branches under ${folder}`);
  return tipsOf(listed, folder);
}

/**
 * Origin's branches as they are there now, with their commits brought here, or null where origin does not answer. No ref
 * of origin's moves for it, but the default branch's: one that the host deleted is not named, and one that
 * `honsha work clear` cleared here does not come back.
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

/** What git says of a merge that it made or that has conflicts: the tree that comes of it, then the files in conflict. */
const MERGED = /^[0-9a-f]{40,}\0/;

/**
 * What the merge of `commit` into the default branch, as it is now, would change there, or null where the two share no
 * commit: nobody merges such a branch. A shallow clone may only lack the commit that they share, and then it is said. Git makes the merge with no ref, index or file of the folder touched: it only
 * writes what comes of it among its objects. It follows a file that the default branch moved, and passes over the
 * repository's attributes, since one can name a program that merges a file.
 */
function mergeOf(root: string, attributes: string, held: string, commit: string): Omit<OtherBranch, "places"> | null {
  const options = ["--write-tree", "-z", "--name-only", "--no-messages"];
  const { output } = tryGit(root, `--attr-source=${attributes}`, "merge-tree", ...options, held, commit);
  if (!MERGED.test(output)) {
    const shared = tryGit(root, "merge-base", held, commit);
    // Git ends with an error and says nothing where there is none.
    if (shared.ok || shared.output !== "") throw new Error(output);
    if (mustGit(root, "rev-parse", "--is-shallow-repository") === "false") return null;
    throw new Error("this clone is shallow, and does not hold where the branch parted: `git fetch --unshallow`");
  }
  // Each name ends with NUL, and what follows the last one is a warning of git's.
  const [tree = "", ...conflicts] = output.split("\0").slice(0, -1);
  // A file that git cannot join, as a binary one, is in conflict and stays in the tree as the default branch has it.
  const files = new Set([...mustDiffNames(root, "--name-only", "--no-renames", held, tree), ...conflicts]);
  return { files, conflicts: new Set(conflicts), unknown: null };
}

/**
 * The branches, here and among `ofOrigin`, whose merge would change on the default branch a file that `wanted` takes,
 * and those of which git cannot say it. `held` is the default branch's ref, and `passedOver` names the branches that
 * are none of these. A branch that was merged changes nothing any more, by a squash too: where both sides made the same
 * change git takes it once. Where the same lines changed again since a squash they are in conflict, and the branch is
 * named until it is deleted: that is a limit which the person took, and `conflicts` lets the reader see it.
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
      return { files: new Set(), conflicts: new Set(), unknown: why };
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
