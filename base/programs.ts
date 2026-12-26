// How the plugin starts a program by its name: the host's, never one that a project's folder holds under that name.
// Whatever starts a program takes `spawnSync` from this file, which sets the process up for it first.

import * as processes from "node:child_process";

export type { SpawnSyncReturns } from "node:child_process";

/** What programs that only read answered, until this process starts one that may change what they read. */
const kept = new Map<string, unknown>();
/** Whether what starts now changes nothing that is kept. */
let isReading = false;
/** Whether a program was started that goes on beside this process, and may change anything at any time. */
let isAccompanied = false;

/** `start`, which forgets what was kept: before, since a program may write as it starts, and after, for what it wrote. */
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

/** Has everything asked again: for who looks once more on purpose, whether or not a program was started since. */
export const forgetRead = (): void => kept.clear();

export const spawnSync = forgetting(processes.spawnSync);
export const spawn = forgetting(processes.spawn, true);
export const execFile = forgetting(processes.execFile, true);

/**
 * What a program answers that only reads. Under a key it is asked once until this process starts a program that may
 * write, so no answer outlives a commit, a fetch, a switch or a push of the plugin's, a scan or a command of the
 * project's: a command waits for each start of a program, and asks git the same thing often. With no key it is asked
 * each time.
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

/** The value that the launcher of Windows, `bin/honsha.cmd`, gives the variable where the host has not set it. */
const SET_BY_THE_LAUNCHER = "honsha";

/** What the host itself says of where Windows looks for a program. */
const HOST_SAYS = process.env[VARIABLE] === SET_BY_THE_LAUNCHER ? undefined : process.env[VARIABLE];

// Windows looks for a program that is named without a folder in the folder that the process runs in, before the
// PATH: for a hook that folder is a project's. This variable turns the lookup off. It is read from the environment of
// the process that starts the program, not from the one given to the program, so it is set here, for this process.
process.env[VARIABLE] = "1";

/**
 * What a git is told before anything else. A folder of a repository can hold files that git takes for a repository of
 * its own, with a configuration that names programs to run: a clone brings it, and a git that is started in that folder
 * would obey it. Told so, git takes no such folder but one that is named to it.
 */
const NO_PLANTED = ["safe.bareRepository", "explicit"] as const;

/** The same for a git that the plugin starts itself, as options before the command. */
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

/** Whether a process is there. One that the system does not let this one signal is there too. */
export function isThere(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error instanceof Error && "code" in error && error.code === "EPERM";
  }
}

/** The environment for a command that is the project's own, as one of `verify`: the host's, as it is without the plugin. */
export function hostEnvironment(): NodeJS.ProcessEnv {
  return { ...process.env, [VARIABLE]: HOST_SAYS };
}
