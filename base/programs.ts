// How the plugin starts a program by its name: the host's, never one that a project's folder holds under that name.
// Whatever starts a program takes `spawnSync` from this file, which sets the process up for it first.

import * as processes from "node:child_process";

export type { SpawnSyncReturns } from "node:child_process";

const kept = new Map<string, unknown>();
let isReading = false;
/** Whether a program was started that goes on beside this process, and may change anything at any time. */
let isAccompanied = false;

/** Forgets what was kept before the start, since a program may write as it starts, and after it, for what it wrote. */
const forgetting = <T extends (...args: never[]) => unknown>(start: T, goesOn = false): T =>
  ((...args: Parameters<T>) => {
    if (isReading) return start(...args);
    if (goesOn) isAccompanied = true;
    kept.clear();
    try {
      return start(...args);
    } finally {
      kept.clear();
    }
  }) as T;

/** For whoever looks once more on purpose, even where no program was started since. */
export const forgetRead = (): void => kept.clear();

export const spawnSync = forgetting(processes.spawnSync);
export const spawn = forgetting(processes.spawn, true);
export const execFile = forgetting(processes.execFile, true);

/**
 * `ask` must only read. Under a key its answer is kept until this process starts a program that may write: a command
 * waits for each start of a program, and asks git the same thing often.
 */
export function reading<T>(key: string | null, ask: () => T): T {
  if (key !== null && kept.has(key)) return kept.get(key) as T;
  isReading = true;
  try {
    const answer = ask();
    if (key !== null && !isAccompanied) kept.set(key, answer);
    return answer;
  } finally {
    isReading = false;
  }
}

const VARIABLE = "NoDefaultCurrentDirectoryInExePath";

/** `bin/honsha.cmd` gives the variable this value where the host has not set it. */
const SET_BY_THE_LAUNCHER = "honsha";

const HOST_SAYS = process.env[VARIABLE] === SET_BY_THE_LAUNCHER ? undefined : process.env[VARIABLE];

// Windows looks for a program named without a folder in the current folder before the PATH, and for a hook that folder
// is a project's: this variable turns that off. It is read from the process that starts the program, not from the
// environment given to the program, so it is set here.
process.env[VARIABLE] = "1";

/**
 * A repository can hold files that git takes for a repository of its own, with a configuration that names programs to
 * run: a git started in that folder would obey it. Told this, git takes no such folder unless it is named to it.
 */
const NO_PLANTED = ["safe.bareRepository", "explicit"] as const;

/** For a git that the plugin starts itself: they go before the command. */
export const GIT_OPTIONS = ["-c", NO_PLANTED.join("=")];

/** The environment for a program that starts a git of its own in the project, as a scanner or a host's. */
export function gitStarterEnvironment(more: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const held = Number(process.env.GIT_CONFIG_COUNT ?? 0) || 0;
  const [key, value] = NO_PLANTED;
  return {
    ...process.env,
    GIT_CONFIG_COUNT: String(held + 1),
    [`GIT_CONFIG_KEY_${held}`]: key,
    [`GIT_CONFIG_VALUE_${held}`]: value,
    ...more,
  };
}

/** A process that the system does not let this one signal is there too. */
export function isThere(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error instanceof Error && "code" in error && error.code === "EPERM";
  }
}

/** For a command of the project's own, such as one of `verify`: the variable is as the host had it. */
export function hostEnvironment(): NodeJS.ProcessEnv {
  return { ...process.env, [VARIABLE]: HOST_SAYS };
}
