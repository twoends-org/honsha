// The one place that starts git.

import { hostEnvironment, spawnSync } from "./programs.ts";

export interface GitOutcome {
  ok: boolean;
  /** Everything that git printed, to stdout and to stderr. */
  output: string;
}

function run(folder: string, args: string[]): GitOutcome & { answer: string } {
  // A path is read as its name is: left to itself, git writes one with letters beyond ASCII in quotes and escapes,
  // and a path that is matched against a name would then match nothing.
  // Git hands its environment on to the hooks of the project, which are its own: it gets the host's.
  const result = spawnSync("git", ["-c", "core.quotepath=false", ...args], {
    cwd: folder,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    env: hostEnvironment(),
  });
  if (result.error) throw new Error(`git could not be started in ${folder}: ${result.error.message}`);
  return {
    ok: result.status === 0,
    answer: result.stdout.trim(),
    output: `${result.stdout}${result.stderr}`.trim(),
  };
}

/** Asks git a question whose answer may be "no": what it printed, or null when it ended with an error. */
export function git(folder: string, ...args: string[]): string | null {
  const outcome = run(folder, args);
  return outcome.ok ? outcome.answer : null;
}

/** Whether the repository has a branch of this name: its own, or origin's, which a clone may not have taken out yet. */
export function hasBranch(folder: string, name: string): boolean {
  return [`refs/heads/${name}`, `refs/remotes/origin/${name}`].some(
    (ref) => git(folder, "rev-parse", "--verify", "--quiet", ref) !== null,
  );
}

/** Runs a git that has to succeed, and throws what it printed when it does not. */
export function mustGit(folder: string, ...args: string[]): string {
  const outcome = run(folder, args);
  if (!outcome.ok) throw new Error(`git ${args.join(" ")} failed: ${outcome.output}`);
  return outcome.answer;
}

/** Runs a git whose failure the caller explains itself. */
export function tryGit(folder: string, ...args: string[]): GitOutcome {
  const { ok, output } = run(folder, args);
  return { ok, output };
}
