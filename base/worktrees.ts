// The worktrees of a repository, as git lists them, and the removal of one, which deletes nothing outside its folder.

import { existsSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { git, mustGit, tryGit } from "./git.ts";

export interface Worktree {
  /** The worktree's folder, as git writes it: with forward slashes on every system. */
  folder: string;
  /** The ref of the branch that it has taken out, as `refs/heads/main`, or null where it is on no branch. */
  branch: string | null;
  /** The commit that it stands on, in full, or null where git lists none. */
  head: string | null;
  locked: boolean;
  /** The repository's own folder, the first that git lists, which git never removes. */
  main: boolean;
}

/**
 * The worktrees of the repository that holds a folder, the main one first, or null where git cannot list them. Read
 * ended by NUL: a folder's name, or the reason of a lock, is then never cut at a line's end.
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

/** A folder by its one name, or null where it is not there: a case, a short name or a link in its path give the same. */
function real(folder: string): string | null {
  try {
    return realpathSync.native(folder);
  } catch {
    return null;
  }
}

/** A folder as it is compared: whole, and in small letters where the system tells no case apart. */
const fold = (path: string): string => (process.platform === "win32" ? resolve(path).toLowerCase() : resolve(path));

/** Whether a folder is another, or inside it, by their paths as they are written: no link is followed here. */
export function isWithin(inner: string, outer: string): boolean {
  const path = relative(fold(outer), fold(inner));
  return path === "" || (path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path));
}

/**
 * Deletes a worktree's folder and what it holds, following no link: where one is, the link goes, and what it leads to
 * stays. Git is asked to forget the worktree only after it, its folder being gone.
 */
function deleteFolder(folder: string): void {
  rmSync(folder, { recursive: true, force: true, maxRetries: 3 });
}

/** Where a worktree stands, as "on main", or as "at 1a2b3c4 on no branch" where its HEAD is no branch's. */
function standing(ref: string | null, commit: string | null): string {
  if (ref !== null && ref !== "HEAD") return `on ${ref.replace(/^refs\/heads\//, "")}`;
  return `at ${commit?.slice(0, 7) ?? "no commit"} on no branch`;
}

/**
 * Removes a worktree where git itself would remove it without `--force`, and gives null; or leaves it, and gives the
 * reason. It checks first that the folder is still the worktree that git lists there, on the same branch, or on none
 * at the same commit, and that it holds neither the folder that runs the command, `root`, nor another worktree. The
 * folder is removed by Node.js, which follows no link, and git then forgets the worktree: Git for Windows's own
 * removal follows a junction out of the worktree, as pnpm makes them in `node_modules`, and deletes the files that it
 * finds there. `remove` deletes the folder: the tests give one that fails, as a folder that a running program holds on
 * Windows does.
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

  // Asked in the folder, git names it as the top of a worktree of this repository, or of another, or none; then its
  // commit, and its branch, or `HEAD` where it is on none.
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

/**
 * Reads the project as it was at `base`, in a copy of that commit that is removed afterwards: `read` is given the
 * copy's folder. No hook of the project runs for the copy.
 */
export function treeAt<T>(root: string, base: string, read: (tree: string) => T): T {
  const tree = mkdtempSync(join(tmpdir(), "honsha-before-"));
  try {
    mustGit(root, "-c", `core.hooksPath=${join(tree, ".no-hooks")}`, "worktree", "add", "--detach", tree, base);
    return read(tree);
  } finally {
    // The copy's folder goes first, as a work's worktree does, and git then forgets the worktree: Git for Windows's
    // own removal of a folder that is there follows a junction out of it. Only where git does not know the copy by this
    // path does the prune forget it, its folder being gone: it forgets every other one whose folder is away too.
    deleteFolder(tree);
    if (!tryGit(root, "worktree", "remove", tree).ok) tryGit(root, "worktree", "prune");
  }
}
