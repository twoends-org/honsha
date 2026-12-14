// The worktrees of a repository, as git lists them.

import { git } from "./git.ts";

export interface Worktree {
  /** The worktree's folder, as git writes it: with forward slashes on every system. */
  folder: string;
  /** The ref of the branch that it has taken out, as `refs/heads/main`, or null where it is on no branch. */
  branch: string | null;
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
      found.push({ folder: field.slice("worktree ".length), branch: null, locked: false, main: found.length === 0 });
      continue;
    }
    const tree = found.at(-1);
    if (tree === undefined) continue;
    if (field.startsWith("branch ")) tree.branch = field.slice("branch ".length);
    else if (field === "locked" || field.startsWith("locked ")) tree.locked = true;
  }
  return found;
}
