// How the plugin starts a program by its name: the host's, never one that a project's folder holds under that name.
// Whatever starts a program takes `spawnSync` from this file, which sets the process up for it first.

import * as processes from "node:child_process";

export type { ExecFileException, SpawnSyncReturns } from "node:child_process";

const kept = new Map<string, unknown>();
let isReading = false;
/** It goes on while this process does, and may change anything at any time. */
let hasProgramBeside = false;

/** Forgets what was kept before the start, since a program may write as it starts, and after it, for what it wrote. */
const forgetting = <T extends (...args: never[]) => unknown>(start: T, goesOn = false): T =>
  ((...args: Parameters<T>) => {
    if (isReading) return start(...args);
    if (goesOn) hasProgramBeside = true;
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
    if (key !== null && !hasProgramBeside) kept.set(key, answer);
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
 * These two stop two things alone, and what else a repository's configuration names still runs, as a filter. By the
 * first git takes no folder that a repository holds for one of its own, unless it is named to it; by the second it asks
 * no program which files changed.
 */
const READS_ALONE = [
  ["safe.bareRepository", "explicit"],
  ["core.fsmonitor", "false"],
] as const;

/** For a git that the plugin starts itself: they go before the command. */
export const GIT_OPTIONS = READS_ALONE.flatMap((each) => ["-c", each.join("=")]);

/** The environment for a program that starts a git of its own in the project, as a scanner or a host's. */
export function gitStarterEnvironment(more: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const held = Number(process.env.GIT_CONFIG_COUNT ?? 0) || 0;
  const added = READS_ALONE.flatMap(([key, value], at) => [
    [`GIT_CONFIG_KEY_${held + at}`, key],
    [`GIT_CONFIG_VALUE_${held + at}`, value],
  ]);
  return {
    ...process.env,
    GIT_CONFIG_COUNT: String(held + READS_ALONE.length),
    ...Object.fromEntries(added),
    ...more,
  };
}

/** Ends a process, or finds that it has ended. */
export function end(pid: number): void {
  try {
    process.kill(pid);
  } catch (error) {
    if (isThere(pid)) throw error;
  }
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

/** Gives how many milliseconds went by, which are more where the machine slept meanwhile. */
export function pause(ms: number): number {
  const from = Date.now();
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  return Date.now() - from;
}
