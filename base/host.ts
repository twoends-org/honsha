// The host of a repository: the module that knows it, how it is asked within a limit of time, and which files are
// pipelines of any host. What is particular to one host is in its module.

import { type Beside, besideOf } from "./beside.ts";
import type { Host, HostProgram } from "./module.ts";
import { spawnSync, type SpawnSyncReturns, gitStarterEnvironment } from "./programs.ts";
import { allModules } from "./registry.ts";
import { withoutSubstituted, runs, type ShellCommand, SUBSTITUTED } from "./shell-line.ts";
import { asData, oneLine } from "./text.ts";

export const hosts = (): (Host & { name: string })[] =>
  allModules().flatMap(({ name, host }) => (host === undefined ? [] : [{ name, ...host }]));

export const hostOf = ({ provider }: { provider: string }): Host | null =>
  hosts().find(({ name }) => name === provider) ?? null;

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
  startedByXargs: ({ name }: HostProgram) =>
    `\`xargs\` gives \`${name}\` words that this line does not show, and one may turn a reading into what is not yours to ` +
    `run: you never start \`${name}\` by it, not even to read. Write its command whole, in a loop where there are many, with ` +
    'each value between double quotes, as "$value".',
  follows: ({ name }: HostProgram, command: string | null) =>
    `A session follows a change on the host by no command of \`${name}\`: run \`${command}\` in the background, which ends when ` +
    "the person merged it, and says what comes next. It is for a change whose pull request is open.",
  unlisted: (program: HostProgram) =>
    `This command of \`${program.name}\`, as the line gives it, is not on the list of what a session runs: ${program.runs()}. ` +
    "Whatever else is the person's, and you take no other way to it. Where the change is ready to be merged or approved, " +
    "say so; for a setting that the plugin asks for, `honsha host` gives them its line; for the rest that the work " +
    "needs, tell them why, and give them the line.",
};

/** An option that goes on with a command inside the line may have its value from it: the `=` says so. */
const forHost = (word: string): string =>
  /^-[^=]*$/.test(word) && word.includes(SUBSTITUTED) ? `${withoutSubstituted(word)}=` : withoutSubstituted(word);

/** `follows` gives the command of the plugin's that follows a change, or null where no module that is on has one. */
export function hostRefusal(
  program: HostProgram,
  commands: ShellCommand[],
  follows: () => string | null,
): string | null {
  for (const { words, startedByXargs } of commands) {
    if (!runs(words, program.name)) continue;
    const does = program.refuses(words.map(forHost)) ?? (startedByXargs ? "startedByXargs" : null);
    if (does === "follows") {
      const command = follows();
      return command === null ? REFUSALS.unlisted(program) : REFUSALS.follows(program, command);
    }
    if (does !== null) return REFUSALS[does](program);
  }
  return null;
}

export interface Answer {
  status: number | null;
  stdout: string;
  stderr: string;
  /**
   * Why it was not asked, or was not waited for any longer, in the plugin's own words: absent where neither is so. It is
   * shown as plain text, on one line, so what others wrote stands in it by `asData` alone.
   */
  why?: string;
}

export interface Ask {
  (args: string[], input?: string): Answer;
  /**
   * Asks what waits for no other answer, `AT_ONCE` at a time, and gives the answers in the same order. Absent where the
   * questions can go one after the other alone.
   */
  together?(questions: string[][]): Answer[];
}

/** How long the doctor waits for the host, all its questions together: past it, it says that it does not know. */
export const HOST_SECONDS = 15;

/**
 * How many questions one command has open at once. A host counts them over all that an account runs, GitHub a hundred at
 * most: with two, twenty projects can be read at the same moment by two commands each.
 */
export const AT_ONCE = 2;

type Ran = Pick<SpawnSyncReturns<string>, "status" | "stdout" | "stderr" | "error">;

/** Runs the host's program with some arguments, and waits for it. */
export interface Run {
  (args: string[], limitMs: number, input?: string): Ran;
  /** Runs it more than once at the same time. */
  beside?(): Beside;
}

/** Starts `command` with no shell between, so that the limit stops the program itself, though not what it started. */
export function spawner(command: [string, ...string[]], cwd: string, environment: NodeJS.ProcessEnv = {}): Run {
  const env = gitStarterEnvironment(environment);
  const run = (args: string[], limitMs: number, input = ""): Ran =>
    spawnSync(command[0], [...command.slice(1), ...args], { cwd, encoding: "utf8", timeout: limitMs, input, env });
  return Object.assign(run, { beside: () => besideOf({ command, cwd, env }) });
}

/** What a host's module knows of the limits by which the host refuses a question. */
export interface Limits {
  /** Why nothing is to be asked now, or null. */
  closed(): string | null;
  /** The answer as its readers know it, and why nothing more is to be asked after it, or null. */
  heard(answer: Answer): { answer: Answer; closed: string | null };
}

const NO_LIMITS: Limits = { closed: () => null, heard: (answer) => ({ answer, closed: null }) };

/** What is waited for beside the limit of time, for a program that it ended to be gone. */
const GRACE_MS = 1000;

const unanswered = (why: string): Answer => ({ status: null, stdout: "", stderr: "", why });

/**
 * The questions share one deadline, so that a host that answers each just in time costs one limit, and not one for
 * each: past it an answer has no status, and the host is asked nothing more. So it is once the host refused one for a
 * limit of its own. A program that cannot be started leaves its texts undefined, and the answer gives the error's
 * message.
 */
export function asker(run: Run, seconds = HOST_SECONDS, limits = NO_LIMITS): Ask {
  const deadline = Date.now() + seconds * 1000;
  const late = `it gave no answer within ${seconds} seconds`;
  let over = limits.closed();
  const left = (): number => deadline - Date.now();
  const isOver = (): boolean => {
    if (left() <= 0) over ??= late;
    return over !== null;
  };
  const heard = ({ error, status, stdout, stderr }: Ran): Answer => {
    if (error !== undefined && (error as NodeJS.ErrnoException).code === "ETIMEDOUT") {
      over ??= late;
      return unanswered(late);
    }
    if (error !== undefined) return { status: null, stdout: "", stderr: error.message };
    const { answer, closed } = limits.heard({ status, stdout: stdout ?? "", stderr: stderr ?? "" });
    over ??= closed;
    return closed === null ? answer : unanswered(closed);
  };
  const ask = (args: string[], input?: string): Answer =>
    isOver() ? unanswered(over ?? late) : heard(run(args, left(), input));

  function together(questions: string[][]): Answer[] {
    const beside = questions.length > 1 ? run.beside?.() : undefined;
    if (beside === undefined) return questions.map((args) => ask(args));
    const answers = new Map<number, Answer>();
    try {
      let next = 0;
      for (let open = 0; ; open--) {
        for (; open < AT_ONCE && next < questions.length && !isOver(); next++, open++)
          beside.start(next, questions[next] ?? [], left());
        if (open === 0) break;
        const ended = beside.next(Math.max(left(), 0) + GRACE_MS);
        if (ended === null) {
          over ??= late;
          break;
        }
        answers.set(ended.id, heard(ended.ended));
      }
    } finally {
      beside.close();
    }
    return questions.map((_, at) => answers.get(at) ?? unanswered(over ?? late));
  }
  return Object.assign(ask, { together });
}

/** The review reads for security a change to what this or `PIPELINE_FILE` matches. */
export const HOST_FOLDER =
  /^\.(github|gitlab|gitea|forgejo|circleci|buildkite|teamcity|woodpecker|azure-pipelines|azuredevops)\//;

export const PIPELINE_FILE =
  /(^|\/)(\.gitlab-ci\.yml|Jenkinsfile(?!\.md$)[^/]*|azure-pipelines[^/]*\.ya?ml|bitbucket-pipelines\.yml|\.travis\.yml|\.drone\.yml|\.woodpecker\.ya?ml|appveyor\.yml|cloudbuild\.ya?ml|buildspec\.ya?ml)$/;

export function isPipeline(path: string): boolean {
  return PIPELINE_FILE.test(path) || (HOST_FOLDER.test(path) && /\.ya?ml$/.test(path));
}

/** The first line of the error that the program ended with, as it wrote it: to look into, and never to show. */
export const errorOf = ({ status, stderr }: Answer): string =>
  status === 0 ? "" : (stderr.trim().split(/\r?\n/)[0] ?? "");

/**
 * Why an answer that failed, or that was not understood, says nothing: the program's error, shown as data. What it
 * printed is no reason: it is the answer or a part of it, and may hold what is not to be told here, as an alert.
 */
export function unknownBy(answer: Answer): { unknown: string } {
  if (answer.why !== undefined) return { unknown: oneLine(answer.why) };
  if (answer.status === 0) return { unknown: "it gave an answer in a form that the plugin does not read" };
  const error = errorOf(answer);
  return { unknown: error === "" ? "it gave no answer" : asData(error) };
}
