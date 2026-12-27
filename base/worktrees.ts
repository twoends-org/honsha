// The worktrees of a repository, as git lists them, and the removal of one, which deletes nothing outside its folder.

import { existsSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { git, mustGit, tryGit } from "./git.ts";
import { shownBranch } from "./text.ts";

export interface Worktree {
  /** As git writes it: with forward slashes on every system. */
  folder: string;
  /** The ref, as `refs/heads/main`, or null where it is on no branch. */
  branch: string | null;
  /** In full, or null where git lists none. */
  head: string | null;
  locked: boolean;
  /** The repository's own folder, the first that git lists, which git never removes. */
  main: boolean;
}

/**
 * The main one first, or null where git cannot list them. Read ended by NUL, since a folder's name or the reason of a
 * lock may hold the end of a line.
 */
export function worktrees(root: string): Worktree[] | null {
  const listed = git(root, "worktree", "list", "--porcelain", "-z");
  if (listed === null) return null;
  const found: Worktree[] = [];
  for (const field of listed.split("\0")) {
    if (field.startsWith("worktree ")) {
      const folder = field.slice("worktree ".length);
      found.push({ folder, branch: null, head: null, locked: false, main: found.length === 0 });
      continue;
    }
    const tree = found.at(-1);
    if (tree === undefined) continue;
    if (field.startsWith("branch ")) tree.branch = field.slice("branch ".length);
    else if (field.startsWith("HEAD ")) tree.head = field.slice("HEAD ".length);
    else if (field === "locked" || field.startsWith("locked ")) tree.locked = true;
  }
  return found;
}

/** Null where the folder is not there. Paths that differ in case, by a short name or by a link give the same one. */
function real(folder: string): string | null {
  try {
    return realpathSync.native(folder);
  } catch {
    return null;
  }
}

const fold = (path: string): string => (process.platform === "win32" ? resolve(path).toLowerCase() : resolve(path));

/** True of the same folder too. The paths are compared as they are written: no link is followed here. */
export function isWithin(inner: string, outer: string): boolean {
  const path = relative(fold(outer), fold(inner));
  return path === "" || (path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path));
}

/** Follows no link: where one is, the link goes, and what it leads to stays. */
function deleteFolder(folder: string): void {
  rmSync(folder, { recursive: true, force: true, maxRetries: 3 });
}

function standing(ref: string | null, commit: string | null): string {
  if (ref !== null && ref !== "HEAD") return `on ${shownBranch(ref.replace(/^refs\/heads\//, ""))}`;
  return `at ${commit?.slice(0, 7) ?? "no commit"} on no branch`;
}

/**
 * Removes a worktree where git would without `--force`, and gives null; or leaves it, and gives the reason. Node.js
 * deletes the folder: Git for Windows's own removal follows a junction out of the worktree, as pnpm makes them in
 * `node_modules`, and deletes the files that it finds there.
 */
export function removeWorktree(root: string, tree: Worktree, remove = deleteFolder): string | null {
  if (tree.main) return "it is the repository's main folder";
  if (tree.locked) return "it is locked";
  const forget = (): string | null => {
    const forgot = tryGit(root, "worktree", "remove", tree.folder);
    return forgot.ok ? null : `git could not forget it: ${forgot.output}`;
  };
  if (!existsSync(tree.folder)) return forget();
  const folder = real(tree.folder);
  if (folder === null) return "its folder cannot be read";

  // `ref` is `HEAD` where the folder is on no branch.
  const [top, common, commit, ref] =
    git(folder, "rev-parse", "--show-toplevel", "--git-common-dir", "HEAD", "--symbolic-full-name", "HEAD")?.split(
      "\n",
    ) ?? [];
  const ours = git(root, "rev-parse", "--git-common-dir");
  if (
    top === undefined ||
    common === undefined ||
    commit === undefined ||
    ref === undefined ||
    ours === null ||
    real(top) !== folder ||
    real(resolve(folder, common)) !== real(resolve(root, ours))
  ) {
    return "the folder there is not that worktree of the repository any more";
  }
  const moved = tree.branch === null ? ref !== "HEAD" || commit !== tree.head : ref !== tree.branch;
  if (moved) return `it is ${standing(ref, commit)} now, not ${standing(tree.branch, tree.head)}`;

  const here = real(root);
  if (here === null || isWithin(here, folder)) return "it holds the folder that runs the command";
  const others = worktrees(root);
  if (others === null) return "git could not list the worktrees, to see what the folder holds";
  const inner = others.find((other) => {
    const at = real(other.folder);
    return at !== null && at !== folder && isWithin(at, folder);
  });
  if (inner !== undefined) return `it holds another worktree, ${inner.folder}`;

  // As git checks it: a folder of the worktree's submodules in its own folder of git, or a submodule taken out.
  const modules = git(folder, "rev-parse", "--git-path", "modules");
  const staged = git(folder, "ls-files", "-z", "--stage");
  if (modules === null || staged === null) return "git could not say whether it holds a submodule";
  const takenOut = staged
    .split("\0")
    .some(
      (entry) => entry.startsWith("160000 ") && existsSync(join(folder, entry.slice(entry.indexOf("\t") + 1), ".git")),
    );
  if (existsSync(resolve(folder, modules)) || takenOut) return "it holds a submodule, which git leaves to the person";

  const status = git(folder, "status", "--porcelain", "--ignore-submodules=none");
  if (status === null) return "git status failed there";
  if (status !== "") return "it holds changes that are not committed";

  // The folder as git lists it: where that is a link, only the link goes, and the folder that it leads to stays.
  try {
    remove(tree.folder);
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    return `its folder could not be removed whole, and what is left of it stays: ${why}`;
  }
  return forget();
}

/** Runs `read` on a copy of the commit `base`, which is removed afterwards. No hook of the project runs for it. */
export function treeAt<T>(root: string, base: string, read: (tree: string) => T): T {
  const tree = mkdtempSync(join(tmpdir(), "honsha-before-"));
  try {
    mustGit(root, "-c", `core.hooksPath=${join(tree, ".no-hooks")}`, "worktree", "add", "--detach", tree, base);
    return read(tree);
  } finally {
    // The folder goes first, for the reason that `removeWorktree` gives. The prune is only for a copy that git does not
    // know by this path: it forgets every other worktree whose folder is away too.
    deleteFolder(tree);
    if (!tryGit(root, "worktree", "remove", tree).ok) tryGit(root, "worktree", "prune");
  }
}
