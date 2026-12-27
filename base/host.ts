// The host of a repository: the module that knows it, how one is asked within a limit of time, and which files of a
// repository are the pipelines of any. The guards of the plugin stop a mistake on this machine; the host is the one place
// that a session cannot get around, and the one that watches while no session runs, so the person should know whether it
// holds. What is particular to one host is in its module.

import type { Host, HostProgram } from "./module.ts";
import { spawnSync, type SpawnSyncReturns, gitStarterEnvironment } from "./programs.ts";
import { allModules } from "./registry.ts";
import { literal, runs, type ShellCommand, SUBSTITUTED } from "./shell-line.ts";
import { firstOf } from "./text.ts";

/** Every host that the plugin knows, with the name of its module. */
export const hosts = (): (Host & { name: string })[] =>
  allModules().flatMap(({ name, host }) => (host === undefined ? [] : [{ name, ...host }]));

/** The host that a profile names, or null where it names none that the plugin knows. */
export const hostOf = ({ provider }: { provider: string }): Host | null =>
  hosts().find(({ name }) => name === provider) ?? null;

/** What a session is told of a command that is not its own to run, by what the host's module says that it does, or `fed`. */
const REFUSALS = {
  merges: () => "The person merges: you never do. Tell them that the change is ready.",
  approves: () =>
    "The person approves a pull request: you never do. Say what you found, and leave the approval to them.",
  settings: () =>
    "The person changes the settings of the repository on the host, with the rules that protect its branches, its " +
    "secrets and its collaborators: you never do. Tell them what to change and why. Where it is a setting that the " +
    "plugin asks for, `honsha host` gives them its line.",
  account: () =>
    "The person chooses the account that you work as on the host, and the rights of its sign-in: you never change " +
    "them, and never have a token printed, or what may print one. Tell them which command needs their account or the " +
    "right, and why, and give them its line.",
  fed: ({ name }: HostProgram) =>
    `\`xargs\` gives \`${name}\` words that this line does not show, and one may turn a reading into what is not yours to ` +
    `run: you never start \`${name}\` by it, not even to read. Write its command whole, in a loop where there are many, with ` +
    'each value between double quotes, as "$value".',
  unlisted: (program: HostProgram) =>
    `This command of \`${program.name}\`, as the line gives it, is not on the list of what a session runs: ${program.runs()}. ` +
    "Whatever else is the person's, and you take no other way to it. Where the change is ready to be merged or approved, " +
    "say so; for a setting that the plugin asks for, `honsha host` gives them its line; for the rest that the work " +
    "needs, tell them why, and give them the line.",
};

/** A word as a host's `refuses` takes it: an option that a command inside the line goes on may have its value from it. */
const forHost = (word: string): string =>
  /^-[^=]*$/.test(word) && word.includes(SUBSTITUTED) ? `${literal(word)}=` : literal(word);

/** Why one of these commands is refused, where it is one of the host's program that a session may not run, or null. */
export function hostRefusal(program: HostProgram, commands: ShellCommand[]): string | null {
  for (const { words, fed } of commands) {
    if (!runs(words, program.name)) continue;
    const does = program.refuses(words.map(forHost)) ?? (fed ? "fed" : null);
    if (does !== null) return REFUSALS[does](program);
  }
  return null;
}

/** What a program that asks the host answered. */
export interface Answer {
  status: number | null;
  stdout: string;
  stderr: string;
}

/** A question to a host: the arguments of its program, and what the program reads on its input. */
export type Ask = (args: string[], input?: string) => Answer;

/** How long the doctor waits for the host, all its questions together: past it, it says that it does not know. */
export const HOST_SECONDS = 15;

/**
 * A `run` for `asker` that starts `command`, a program and its first arguments, with no shell, in `cwd`, and stops it
 * at the milliseconds given: with no shell between, the limit stops the program itself, though not what it started.
 * `environment` is what the program is told beside what this process is.
 */
export const spawner =
  (command: [string, ...string[]], cwd: string, environment: NodeJS.ProcessEnv = {}) =>
  (args: string[], ms: number, input = ""): SpawnSyncReturns<string> =>
    spawnSync(command[0], [...command.slice(1), ...args], {
      cwd,
      encoding: "utf8",
      timeout: ms,
      input,
      env: gitStarterEnvironment(environment),
    });

/**
 * Asks the host through `run`, which takes the arguments and the milliseconds left, and gives what `spawnSync` gives.
 * The questions share one deadline: a host that answers each just in time costs one limit, not one for each. Where
 * `run` ends at its limit, or no time is left, the answer says so with no status, and the host is asked nothing more.
 * A program that cannot be started leaves its texts undefined, which the answer gives as its error's message.
 */
export function asker(
  run: (args: string[], ms: number, input?: string) => SpawnSyncReturns<string>,
  seconds = HOST_SECONDS,
): Ask {
  const deadline = Date.now() + seconds * 1000;
  const silent: Answer = { status: null, stdout: "", stderr: `it gave no answer within ${seconds} seconds` };
  let gaveUp = false;
  return (args, input) => {
    const left = deadline - Date.now();
    if (gaveUp || left <= 0) {
      gaveUp = true;
      return { ...silent };
    }
    const result = run(args, left, input);
    if (result.error !== undefined) {
      if ((result.error as NodeJS.ErrnoException).code === "ETIMEDOUT") {
        gaveUp = true;
        return { ...silent };
      }
      return { status: null, stdout: "", stderr: result.error.message };
    }
    return { status: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
  };
}

/** The folders where the hosts, and the services that run pipelines for them, look for their own files. */
export const HOST_FOLDER =
  /^\.(github|gitlab|gitea|forgejo|circleci|buildkite|teamcity|woodpecker|azure-pipelines|azuredevops)\//;

/** The pipelines that are one file, by name and in any folder. */
export const PIPELINE_FILE =
  /(^|\/)(\.gitlab-ci\.yml|Jenkinsfile(?!\.md$)[^/]*|azure-pipelines[^/]*\.ya?ml|bitbucket-pipelines\.yml|\.travis\.yml|\.drone\.yml|\.woodpecker\.ya?ml|appveyor\.yml|cloudbuild\.ya?ml|buildspec\.ya?ml)$/;

/** Whether a file is a pipeline of some host: the one list for the review, which reads a change to one for security. */
export function isPipeline(path: string): boolean {
  return PIPELINE_FILE.test(path) || (HOST_FOLDER.test(path) && /\.ya?ml$/.test(path));
}

/** Why a program's answer says nothing: the first line of what it said, its errors first. */
export const unknownBy = ({ stdout, stderr }: Answer): { unknown: string } => ({
  unknown: firstOf(stderr.trim() || stdout.trim()) || "it gave no answer",
});
