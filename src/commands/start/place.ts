// Where a work item's work happens (design §4 `start`, core "one work item per branch and worktree").
//
// - On a branch other than the default: the session already has its place, such as the worktree and branch
//   that the desktop app or `claude --bg` made for it. The item takes that branch as it is.
// - In a linked worktree on the default branch or a detached HEAD: the item's branch is created there.
// - In the main checkout on the default branch or a detached HEAD: a new worktree is made, on a new branch from
//   the freshly fetched default branch, under `.claude/worktrees/`, where Claude Code keeps its own worktrees.
//   It is inside the repository, so the session can move there and keep its permissions.
//
// The item's branch is `item/<n>-<slug of the title>`.
import path from "node:path";
import { CliError, errorMessage } from "../../lib/errors.ts";
import { runOk, runSync } from "../../lib/exec.ts";
import { baseRef, currentBranch, defaultBranch, gitDir } from "../../lib/git.ts";

export interface Place {
  /** The folder to work in. */
  dir: string;
  branch: string;
  made: "nothing" | "branch" | "worktree";
}

const SLUG_CHARS = 40;

export function choosePlace(root: string, number: number, title: string): Place {
  const current = currentBranch(root);
  const main = defaultBranch(root);
  if (current !== undefined && current !== main) return { dir: root, branch: current, made: "nothing" };
  const branch = itemBranch(number, title);
  if (isLinkedWorktree(root)) {
    runOk("git", ["switch", "--quiet", "--create", branch], { cwd: root });
    return { dir: root, branch, made: "branch" };
  }
  if (runSync("git", ["remote", "get-url", "origin"], { cwd: root }).code === 0) {
    // Never waits on a sign-in prompt or a stalled network.
    const env = { ...process.env, GIT_TERMINAL_PROMPT: "0" };
    runOk("git", ["fetch", "--quiet", "origin", main], { cwd: root, env, timeoutMs: 120_000 });
  }
  const dir = path.join(root, ".claude", "worktrees", branch.replace("/", "-"));
  try {
    runOk("git", ["worktree", "add", "--quiet", "-b", branch, dir, baseRef(root)], { cwd: root });
  } catch (error) {
    throw new CliError(`${errorMessage(error)}\nThe item may already have its worktree: see \`git worktree list\`.`);
  }
  return { dir, branch, made: "worktree" };
}

export function itemBranch(number: number, title: string): string {
  const slug = title
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, SLUG_CHARS)
    .replace(/^-+|-+$/g, "");
  return slug === "" ? `item/${number}` : `item/${number}-${slug}`;
}

/** A linked worktree has its own git folder; the main checkout's is the common one. */
function isLinkedWorktree(root: string): boolean {
  const common = runOk("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: root }).trim();
  return path.resolve(common) !== gitDir(root);
}
