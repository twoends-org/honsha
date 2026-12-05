// Running the GitHub CLI. Commands receive the runner, so tests answer for GitHub and make no real call.
import { CliError } from "./errors.ts";
import { failure, run, type RunResult } from "./exec.ts";
import { originUrl } from "./git.ts";
import { hasFields, parseJson } from "./json.ts";

/** Runs `gh` with these arguments; `input` goes to its standard input. */
export type GhRunner = (args: readonly string[], input?: string) => Promise<RunResult>;

/** What `start` and `pr` reach outside the repository with. Tests replace it. */
export interface GitHubIO {
  gh: GhRunner;
  write: (text: string) => void;
  now: () => Date;
}

// A stalled network call must not hold a session forever.
const TIMEOUT_MS = 120_000;

export const runGh: GhRunner = (args, input) =>
  run("gh", args, input === undefined ? { timeoutMs: TIMEOUT_MS } : { input, timeoutMs: TIMEOUT_MS });

export const realIO: GitHubIO = { gh: runGh, write: (text) => process.stdout.write(text), now: () => new Date() };

/** gh's standard output; throws its `failure` (lib/exec.ts) when it fails. */
export async function ghOk(gh: GhRunner, args: readonly string[], input?: string): Promise<string> {
  const result = await gh(args, input);
  if (result.code !== 0) throw failure(`gh ${args.slice(0, 2).join(" ")}`, result);
  return result.stdout;
}

export async function ghJson(gh: GhRunner, args: readonly string[]): Promise<unknown> {
  const value = parseJson(await ghOk(gh, args));
  if (value === undefined) throw new CliError(`gh ${args.slice(0, 2).join(" ")} did not answer with JSON`);
  return value;
}

const GITHUB_REMOTE =
  /^(?:(?:https:\/\/(?:[^@/]+@)?|ssh:\/\/git@)github\.com\/|git@github\.com:)([A-Za-z0-9-]+\/[\w.-]+?)(?:\.git)?\/?$/;

/**
 * owner/name of a GitHub repository URL (HTTPS, with or without a user part, or SSH), or undefined for any other URL.
 * It becomes part of API paths: GitHub's own characters only, and no `.` or `..` segment.
 */
export const githubRepo = (url: string): string | undefined =>
  [GITHUB_REMOTE.exec(url)?.[1]].find((repo) => repo !== undefined && !/\/\.{1,2}$/.test(repo));

/** owner/name of the GitHub repository that origin points to. */
export function originRepo(root: string): string {
  const repo = githubRepo(originUrl(root) ?? "");
  // The URL itself stays out of the message: it can carry a token.
  if (repo === undefined) throw new CliError("origin is not a github.com repository: its PRs and checks go there");
  return repo;
}

/** Whether anyone can read the repository: then no personal name may reach it (lib/names.ts). */
export async function isPublicRepo(gh: GhRunner, repo: string): Promise<boolean> {
  const value = await ghJson(gh, ["repo", "view", repo, "--json", "visibility"]);
  if (!hasFields(value, { visibility: "string" }))
    throw new CliError(`gh repo view ${repo} did not say the repository's visibility`);
  return value.visibility.toUpperCase() === "PUBLIC";
}
