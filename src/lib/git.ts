// Git queries shared by the commands. Every function takes the folder to run in.
import { createHash } from "node:crypto";
import path from "node:path";
import { CliError } from "./errors.ts";
import { runOk, runSync } from "./exec.ts";

interface ChangedFile {
  /** A added, M modified, D deleted, R renamed, C copied, T type changed, U unmerged, ? untracked. */
  status: "A" | "M" | "D" | "R" | "C" | "T" | "U" | "?";
  /** POSIX path relative to the repository root. */
  path: string;
  /** For renames and copies, the previous path. */
  oldPath?: string;
}

function git(cwd: string, args: string[]): string {
  return runOk("git", args, { cwd });
}

function gitMaybe(cwd: string, args: string[]): string | undefined {
  const result = runSync("git", args, { cwd });
  return result.code === 0 ? result.stdout : undefined;
}

export function isRepo(cwd: string): boolean {
  return gitMaybe(cwd, ["rev-parse", "--is-inside-work-tree"])?.trim() === "true";
}

export function repoRoot(cwd: string): string {
  return path.resolve(git(cwd, ["rev-parse", "--show-toplevel"]).trim());
}

/** The git folder of this worktree (per worktree, so per work item). */
export function gitDir(cwd: string): string {
  return path.resolve(git(cwd, ["rev-parse", "--absolute-git-dir"]).trim());
}

export function headCommit(cwd: string): string {
  return git(cwd, ["rev-parse", "HEAD"]).trim();
}

/** origin's URL, or undefined when the repository has no origin. It can carry a token: it never reaches the output. */
export function originUrl(cwd: string): string | undefined {
  const url = gitMaybe(cwd, ["remote", "get-url", "origin"])?.trim();
  return url === "" ? undefined : url;
}

/** The checked-out branch, or undefined on a detached HEAD. */
export function currentBranch(cwd: string): string | undefined {
  const branch = gitMaybe(cwd, ["symbolic-ref", "--quiet", "--short", "HEAD"])?.trim();
  return branch === "" ? undefined : branch;
}

function refExists(cwd: string, ref: string): boolean {
  return gitMaybe(cwd, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]) !== undefined;
}

/** The repository's default branch: origin/HEAD when known, else a local main or master. */
export function defaultBranch(cwd: string): string {
  const remote = gitMaybe(cwd, ["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"])?.trim();
  if (remote !== undefined && remote !== "") return remote.replace(/^origin\//, "");
  for (const candidate of ["main", "master"]) {
    if (refExists(cwd, `refs/heads/${candidate}`)) return candidate;
  }
  throw new CliError("cannot tell the default branch: no origin/HEAD and no main or master branch");
}

/** The ref a work item is compared against: origin/<default> when it exists, else the local default branch. */
export function baseRef(cwd: string): string {
  const branch = defaultBranch(cwd);
  return refExists(cwd, `refs/remotes/origin/${branch}`) ? `origin/${branch}` : branch;
}

export function mergeBase(cwd: string, ref: string = baseRef(cwd)): string {
  return git(cwd, ["merge-base", "HEAD", ref]).trim();
}

/**
 * Files changed since `base`. By default the committed range base..HEAD; with `workingTree`, everything on
 * disk compared with base, untracked files included.
 */
export function changedFiles(
  cwd: string,
  base: string = mergeBase(cwd),
  options: { workingTree?: boolean } = {},
): ChangedFile[] {
  const range = options.workingTree ? [base] : [base, "HEAD"];
  const files = parseNameStatus(git(cwd, ["diff", "--name-status", "-z", "-M", ...range]));
  if (options.workingTree) {
    for (const file of git(cwd, ["ls-files", "--others", "--exclude-standard", "-z"]).split("\0")) {
      if (file !== "") files.push({ status: "?", path: file });
    }
  }
  return files;
}

/** The committed diff base..HEAD as text, renames detected. */
export function diffText(cwd: string, base: string = mergeBase(cwd)): string {
  return git(cwd, ["diff", "--no-color", "--no-ext-diff", "-M", base, "HEAD"]);
}

/**
 * The messages of the branch's own commits after `since`, newest first, each under its short hash: a merge of the
 * default branch shows as one commit. `since` must be a full commit hash, never an option.
 */
export function commitMessages(cwd: string, since: string): string {
  return git(cwd, ["log", "--first-parent", "--format=commit %h%n%B", `${since}..HEAD`]);
}

/** The lines base..HEAD adds and deletes, renames detected; a binary file ("-") counts none. */
export function changedLineCount(cwd: string, base: string = mergeBase(cwd)): number {
  // Each line's first two fields: the added and deleted counts, "-" for a binary file.
  const counts = git(cwd, ["diff", "--numstat", "-M", base, "HEAD"])
    .split("\n")
    .flatMap((line) => line.split("\t").slice(0, 2));
  return counts.reduce((sum, count) => sum + (/^\d+$/.test(count) ? Number(count) : 0), 0);
}

export function isClean(cwd: string): boolean {
  return git(cwd, ["status", "--porcelain=v1", "-z", "--untracked-files=normal"]) === "";
}

/**
 * Identifies exactly what a stamp vouches for: the base it was compared with and the committed content.
 * Requires a clean working tree, so that the stamp cannot cover changes that were never committed.
 */
export function stampKey(cwd: string, base: string = mergeBase(cwd)): string {
  if (!isClean(cwd)) throw new CliError("the working tree has uncommitted changes: commit them first");
  const tree = git(cwd, ["rev-parse", "HEAD^{tree}"]).trim();
  return createHash("sha256").update(`${base}\n${tree}`).digest("hex");
}

/** `--name-status -z`: a status, then one path, or two (old, new) for a rename or a copy. */
function parseNameStatus(output: string): ChangedFile[] {
  const tokens = output.split("\0");
  const files: ChangedFile[] = [];
  // The output ends with a NUL, so the last token is empty.
  for (let i = 0; i < tokens.length - 1;) {
    const status = tokens[i]?.charAt(0) ?? "";
    const pair = status === "R" || status === "C";
    const [first = "", second = ""] = tokens.slice(i + 1, i + (pair ? 3 : 2));
    if (isStatus(status)) files.push(pair ? { status, path: second, oldPath: first } : { status, path: first });
    i += pair ? 3 : 2;
  }
  return files;
}

function isStatus(value: string): value is ChangedFile["status"] {
  return /^[AMDRCTU]$/.test(value);
}
