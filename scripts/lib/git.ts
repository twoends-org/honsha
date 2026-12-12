// The one place that starts git.

import { hostEnvironment, spawnSync } from "./programs.ts";

export interface GitOutcome {
  ok: boolean;
  /** Everything that git printed, to stdout and to stderr. */
  output: string;
}

function run(folder: string, args: string[]): GitOutcome & { answer: string; stdout: string } {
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
    stdout: result.stdout,
    output: `${result.stdout}${result.stderr}`.trim(),
  };
}

function must(folder: string, args: string[]): ReturnType<typeof run> {
  const outcome = run(folder, args);
  if (!outcome.ok) throw new Error(`git ${args.join(" ")} failed: ${outcome.output}`);
  return outcome;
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
  return must(folder, args).answer;
}

/**
 * Runs a git command that lists names, and has to succeed: the names as git holds them, ended by NUL with `-z` after
 * the command and none trimmed. Otherwise git writes a name that holds a double quote, a backslash or a control
 * character in quotes and escapes, and it matches no pattern; what a reader is shown of one is the caller's to quote.
 */
export function mustGitNames(folder: string, command: string, ...args: string[]): string[] {
  return must(folder, [command, "-z", ...args])
    .stdout.split("\0")
    .filter((name) => name !== "");
}

/** Runs a git whose failure the caller explains itself. */
export function tryGit(folder: string, ...args: string[]): GitOutcome {
  const { ok, output } = run(folder, args);
  return { ok, output };
}
