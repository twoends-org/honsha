// The one place that starts git.

import { PLUGIN_ROOT } from "./paths.ts";
import { GIT_OPTIONS, hostEnvironment, reading, spawnSync } from "./programs.ts";

export interface GitOutcome {
  ok: boolean;
  /** Everything that git printed, to stdout and to stderr. */
  output: string;
}

/** The option by which a git passes over the attributes of a repository, which came with 2.41. */
const ATTRIBUTES = "--attr-source";

const TOO_OLD =
  "git is older than 2.41, the oldest that the plugin can compare commits with: `honsha doctor` says how to update it";

/** What git printed as it ended, or, where it does not know that option, what the reader has to do about it. */
function explained(status: number | null, output: string): string {
  // Git ends with 129 on words that it does not know, and names the option, in the person's language.
  return status === 129 && output.includes(ATTRIBUTES) ? TOO_OLD : output;
}

/**
 * The commands of git that run the project's own hooks. Git hands an option on to them, and what a hook does in a
 * repository of its own, as the bare one of a test, is not the plugin's to refuse. Each is run where git was asked for
 * something before, under the options.
 */
const RUN_HOOKS = new Set(["commit", "merge", "push", "switch", "worktree"]);

/** What git may answer at most, in MiB: what is longer is read by nobody. */
const MOST_MIB = 64;

interface Ran extends GitOutcome {
  answer: string;
  stdout: string;
}

/** The commands of git that read the commits and the refs: what one answered holds until something may have changed them. */
const READ_COMMITS = new Set([
  "cat-file",
  "for-each-ref",
  "log",
  "ls-tree",
  "merge-base",
  "rev-list",
  "rev-parse",
  "show",
]);

/** Those that change neither, and may read what changes with no program started, as the files of the folder. */
const READ_MORE = new Set(["diff", "hash-object", "ls-files", "status", "version"]);

/** Whether a git reads the commits and the refs and nothing else, as a diff does that names two and writes no file. */
function readsCommits(command: string, args: string[]): boolean {
  if (command !== "diff") return READ_COMMITS.has(command) || args.join(" ") === "branch --show-current";
  const words = args.slice(args.indexOf("diff") + 1, args.includes("--") ? args.indexOf("--") : 0);
  return (
    words.filter((word) => !word.startsWith("-")).length === 2 && !words.some((word) => word.startsWith("--output"))
  );
}

/** Runs a git, or gives what the same one answered where nothing can have changed it since. */
function run(folder: string, args: string[], more: Record<string, string> = {}, most?: number): Ran {
  const command = args[args[0]?.startsWith(`${ATTRIBUTES}=`) ? 1 : 0] ?? "";
  const ask = (): Ran => start(folder, args, more, most);
  if (readsCommits(command, args)) return reading(JSON.stringify([folder, args, more]), ask);
  return READ_MORE.has(command) ? reading(null, ask) : ask();
}

function start(folder: string, args: string[], more: Record<string, string>, most?: number): Ran {
  // A path is read as its name is: left to itself, git writes one with letters beyond ASCII in quotes and escapes,
  // and a path that is matched against a name would then match nothing.
  // Git hands its environment on to the hooks of the project, which are its own: it gets the host's.
  const result = spawnSync(
    "git",
    [...(RUN_HOOKS.has(args[0] ?? "") ? [] : GIT_OPTIONS), "-c", "core.quotepath=false", ...args],
    {
      cwd: folder,
      encoding: "utf8",
      maxBuffer: MOST_MIB * 1024 * 1024,
      timeout: most,
      env: { ...hostEnvironment(), ...more },
    },
  );
  if (result.error !== undefined && "code" in result.error && result.error.code === "ETIMEDOUT") {
    const output = `git gave no answer within ${(most ?? 0) / 1000} s, and was stopped`;
    return { ok: false, answer: "", stdout: "", output };
  }
  if (result.error !== undefined && "code" in result.error && result.error.code === "ENOBUFS") {
    // An option of git's own may come before it: of those that take the word that follows, the plugin gives -c and -C.
    const command = args.find((each, at) => !each.startsWith("-") && !/^-[cC]$/.test(args[at - 1] ?? ""));
    throw new Error(`git ${command} answered with more than the ${MOST_MIB} MiB that are read of it, in ${folder}`);
  }
  if (result.error) throw new Error(`git could not be started in ${folder}: ${result.error.message}`);
  return {
    ok: result.status === 0,
    answer: result.stdout.trim(),
    stdout: result.stdout,
    output: explained(result.status, `${result.stdout}${result.stderr}`.trim()),
  };
}

function must(folder: string, args: string[], more?: Record<string, string>): ReturnType<typeof run> {
  const outcome = run(folder, args, more);
  if (outcome.output === TOO_OLD) throw new Error(TOO_OLD);
  if (!outcome.ok) throw new Error(`git ${args.join(" ")} failed: ${outcome.output}`);
  return outcome;
}

/**
 * Asks git for a value or a path as git holds it: what it printed less the LF that ends it, or null where it ended
 * with an error. Git ends its answer with LF on Windows too, so a CR before it is the value's own. `git` trims its
 * answer, which would take a space, a tab or a CR of the value with it, and name another path than git's.
 */
export function gitValue(folder: string, ...args: string[]): string | null {
  const outcome = run(folder, args);
  return outcome.ok ? outcome.stdout.replace(/\n$/, "") : null;
}

/**
 * Makes a commit out of a tree with no branch that moves, and gives its hash. It is dated as the commit `like`: made
 * again out of the same, by the same person, it is the same commit, but where a signature holds the time it was made at.
 */
export function commitTree(folder: string, like: string, ...args: string[]): string {
  const date = must(folder, ["log", "-1", "--no-show-signature", "--format=%cI", like]).answer;
  return must(folder, ["commit-tree", ...args], { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date }).answer;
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
  return namesIn(must(folder, [command, "-z", ...args]).stdout);
}

const namesIn = (listed: string): string[] => listed.split("\0").filter((name) => name !== "");

/** Whether the machine's git can pass over the attributes of a repository, once it was asked. */
let knowsAttributes: boolean | undefined;

/** The tree that holds no file, as each folder's git names it: a repository's hashes are of one kind or another. */
const emptyTrees = new Map<string, string>();

function emptyTree(folder: string): string {
  const known = emptyTrees.get(folder);
  if (known !== undefined) return known;
  // The tree is read from the standard input, which is empty.
  const { answer } = must(folder, ["hash-object", "-t", "tree", "--stdin"]);
  emptyTrees.set(folder, answer);
  return answer;
}

/**
 * The arguments of a git that compares commits by what they hold, whatever the repository or the person's git says of
 * how a file is shown. Every diff that the plugin asks for takes them: what a reviewer reads, and what says that
 * nothing changed, cannot hang on a file of the change itself.
 * - The attributes are read from a tree that holds none: they can call a file of text binary, or have it converted.
 * - No program of the person's shows the diff or converts a file for it, and no sign of colour is written.
 * - The commit that a submodule is at is compared as any other entry, and so is what lies outside the folder.
 * A git older than 2.41 does not know the first: the command stops, and says which git it needs.
 */
export function diffArgs(folder: string, ...args: string[]): string[] {
  return [
    `${ATTRIBUTES}=${emptyTree(folder)}`,
    "diff",
    "--no-ext-diff",
    "--no-textconv",
    "--no-color",
    "--ignore-submodules=none",
    "--no-relative",
    ...args,
  ];
}

/** The arguments of a git that says what each commit of a range changes, under the same rules: a merge, what it alone does. */
export const commitsArgs = (folder: string, ...args: string[]): string[] => {
  const [attributes = "", , ...options] = diffArgs(folder);
  return [attributes, "log", ...options, "--patch", "--cc", "--reverse", "--format=commit %H%n%n%B", ...args];
};

/** The names that such a diff lists, with the option that has it list them, as `mustGitNames` gives names. */
export function mustDiffNames(folder: string, ...args: string[]): string[] {
  return namesIn(must(folder, diffArgs(folder, "-z", ...args)).stdout);
}

/**
 * For a program that starts git by itself: what `GIT_ATTR_SOURCE` holds in its environment for that git to read no
 * attribute of the repository, or null where git is older than 2.41. That one takes no notice of the variable and
 * says nothing of it, so it is asked for the option, which it refuses.
 */
export function attributesPassedOver(folder: string, ask?: typeof tryGit): string | null {
  const tree = emptyTree(folder);
  const passesOver = (by: typeof tryGit): boolean => by(folder, `${ATTRIBUTES}=${tree}`, "version").ok;
  if (ask !== undefined) return passesOver(ask) ? tree : null;
  // The git of the machine is one, whatever the folder.
  knowsAttributes ??= passesOver(tryGit);
  return knowsAttributes ? tree : null;
}

/** Runs a git whose failure the caller explains itself. */
export function tryGit(folder: string, ...args: string[]): GitOutcome {
  const { ok, output } = run(folder, args);
  return { ok, output };
}

/**
 * What has git ask nobody for a password, in the terminal, by its credential manager or by the system's window, which
 * Git for Windows names in SSH_ASKPASS: a session could not answer, and would wait. A program that the person or their
 * editor gave git itself, by GIT_ASKPASS or `core.askPass`, is where their credentials are, and goes on answering. `ssh`
 * takes the passphrase of a key from its agent, and asks for it only where there is a terminal.
 */
const ASKS_NOBODY = { GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never", SSH_ASKPASS: "" };

/** How long a git that asks origin may take, in milliseconds; a push also runs the project's own hook. */
const ORIGIN_MS = 2 * 60 * 1000;
const PUSH_MS = 15 * 60 * 1000;

/**
 * Runs a git that reaches origin, and so may wait on a host that does not answer: a `fetch`, a `push` or an
 * `ls-remote`. It is stopped once it is past its limit, and its failure, which the caller explains, then says so.
 */
export function askingOrigin(
  folder: string,
  args: ["fetch" | "ls-remote" | "push", ...string[]],
  most = args[0] === "push" ? PUSH_MS : ORIGIN_MS,
): GitOutcome & { stdout: string } {
  const { ok, output, stdout } = run(folder, args, ASKS_NOBODY, most);
  return { ok, output, stdout };
}

/** How long the plugin waits for the host of its own repository, in milliseconds: a session waits for it to start. */
const PUBLISHED_MS = 6000;

/**
 * The last commit of the default branch of the repository at an address, or null where it does not answer in time. No
 * folder of a project is read for it, whose git may send an address elsewhere, and nobody is asked for a password.
 */
export function publishedHead(address: string, most = PUBLISHED_MS): string | null {
  const result = spawnSync("git", [...GIT_OPTIONS, "ls-remote", "--quiet", "--", address, "HEAD"], {
    cwd: PLUGIN_ROOT,
    encoding: "utf8",
    timeout: most,
    stdio: ["ignore", "pipe", "ignore"],
    env: { ...hostEnvironment(), ...ASKS_NOBODY },
  });
  return result.status === 0 ? (/^[0-9a-f]+(?=\tHEAD$)/m.exec(result.stdout)?.[0] ?? null) : null;
}

/**
 * What git said, without the credentials that an address holds before its host, as `https://user:token@host/`: the
 * address of a remote can hold them, and what git or a hook says of a push that failed can repeat the address. What
 * stands between `://` and the last `@` before the next `/` goes, whatever the scheme. A session reads what a
 * command shows, and its transcript keeps it.
 */
export function withoutCredentials(said: string): string {
  return said.replaceAll(/\b([a-z][a-z0-9+.-]*:\/\/)[^\s/]+@/gi, "$1");
}
