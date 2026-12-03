// Running the GitHub CLI. Commands receive the runner, so tests answer for GitHub and make no real call.
import { CliError } from "./errors.ts";
import { programMessage, run, runOk, type RunResult } from "./exec.ts";
import { isRecord } from "./json.ts";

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

export const runGh: GhRunner = (args, input) => run("gh", args, input === undefined ? { timeoutMs: TIMEOUT_MS } : { input, timeoutMs: TIMEOUT_MS });

export const realIO: GitHubIO = { gh: runGh, write: (text) => process.stdout.write(text), now: () => new Date() };

/** gh's standard output; throws with gh's own message when it fails. */
export async function ghOk(gh: GhRunner, args: readonly string[], input?: string): Promise<string> {
  const result = await gh(args, input);
  if (result.code !== 0) throw new CliError(`gh ${args.slice(0, 2).join(" ")} failed (exit ${result.code}): ${programMessage(result)}`);
  return result.stdout;
}

export async function ghJson(gh: GhRunner, args: readonly string[]): Promise<unknown> {
  const text = await ghOk(gh, args);
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new CliError(`gh ${args.slice(0, 2).join(" ")} did not answer with JSON`);
  }
}

const GITHUB_REMOTE = /^(?:https:\/\/(?:[^@/]+@)?github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/;

/** owner/name of the GitHub repository that origin points to. */
export function originRepo(root: string): string {
  const url = runOk("git", ["remote", "get-url", "origin"], { cwd: root }).trim();
  const [, repo] = GITHUB_REMOTE.exec(url) ?? [];
  // The URL itself stays out of the message: it can carry a token.
  if (repo === undefined) throw new CliError("origin is not a github.com repository: its PRs and checks go there");
  return repo;
}

/** Whether anyone can read the repository: then no personal name may reach it (lib/names.ts). */
export async function isPublicRepo(gh: GhRunner, repo: string): Promise<boolean> {
  const value = await ghJson(gh, ["repo", "view", repo, "--json", "visibility"]);
  const visibility = isRecord(value) ? value["visibility"] : undefined;
  if (typeof visibility !== "string") throw new CliError(`gh repo view ${repo} did not say the repository's visibility`);
  return visibility.toUpperCase() === "PUBLIC";
}
