// How the plugin starts a program by its name: the host's, never one that a project's folder holds under that name.
// Whatever starts a program takes `spawnSync` from this file, which sets the process up for it first.

export { spawnSync } from "node:child_process";

const VARIABLE = "NoDefaultCurrentDirectoryInExePath";

/** The value that the launcher of Windows, `bin/honsha.cmd`, gives the variable where the host has not set it. */
const SET_BY_THE_LAUNCHER = "honsha";

/** What the host itself says of where Windows looks for a program. */
const HOST_SAYS = process.env[VARIABLE] === SET_BY_THE_LAUNCHER ? undefined : process.env[VARIABLE];

// Windows looks for a program that is named without a folder in the folder that the process runs in, before the
// PATH: for a hook that folder is a project's. This variable turns the lookup off. It is read from the environment of
// the process that starts the program, not from the one given to the program, so it is set here, for this process.
process.env[VARIABLE] = "1";

/** The environment for a command that is the project's own, as one of `verify`: the host's, as it is without the plugin. */
export function hostEnvironment(): NodeJS.ProcessEnv {
  return { ...process.env, [VARIABLE]: HOST_SAYS };
}
