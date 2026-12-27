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

function explained(status: number | null, output: string): string {
  // Git ends with 129 on words that it does not know, and names the option, in the person's language.
  return status === 129 && output.includes(ATTRIBUTES) ? TOO_OLD : output;
}

/**
 * Git hands an option on to the project's own hooks, which these run, and what a hook does in a repository of its own,
 * as a bare one, is not the plugin's to refuse. So they go without `GIT_OPTIONS`: each runs where git was asked
 * something before, under them.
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

/**
 * These change neither, but are asked each time: they may read what changes with no program started, as the files of
 * the folder.
 */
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
function run(folder: string, args: string[], more: Record<string, string> = {}, limitMs?: number): Ran {
  const command = args[args[0]?.startsWith(`${ATTRIBUTES}=`) ? 1 : 0] ?? "";
  const ask = (): Ran => start(folder, args, more, limitMs);
  if (readsCommits(command, args)) return reading(JSON.stringify([folder, args, more]), ask);
  // The other forms of `config` may write.
  return READ_MORE.has(command) || (command === "config" && args.includes("--get")) ? reading(null, ask) : ask();
}

function start(folder: string, args: string[], more: Record<string, string>, limitMs?: number): Ran {
  // Without `core.quotepath=false` git quotes and escapes a path with letters beyond ASCII, which then matches no name.
  // The environment is the host's, since git hands it on to the project's own hooks.
  const result = spawnSync(
    "git",
    [...(RUN_HOOKS.has(args[0] ?? "") ? [] : GIT_OPTIONS), "-c", "core.quotepath=false", ...args],
    {
      cwd: folder,
      encoding: "utf8",
      maxBuffer: MOST_MIB * 1024 * 1024,
      timeout: limitMs,
      env: { ...hostEnvironment(), ...more },
    },
  );
  if (result.error !== undefined && "code" in result.error && result.error.code === "ETIMEDOUT") {
    const output = `git gave no answer within ${(limitMs ?? 0) / 1000} s, and was stopped`;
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
 * What git printed less the LF that ends it, on Windows too, or null where it ended with an error. `git` trims its
 * answer, and so would lose a space, a tab or a CR that is the value's own, and name another path.
 */
export function gitValue(folder: string, ...args: string[]): string | null {
  const outcome = run(folder, args);
  return outcome.ok ? outcome.stdout.replace(/\n$/, "") : null;
}

/**
 * Makes a commit that no branch moves to, and gives its hash. It is dated as `like`, so that made again by the same
 * person out of the same it is the same commit, but where a signature holds its own time.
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

/** A clone may know a branch of origin's that it has not taken out yet. */
export function hasBranch(folder: string, name: string): boolean {
  return [`refs/heads/${name}`, `refs/remotes/origin/${name}`].some(
    (ref) => git(folder, "rev-parse", "--verify", "--quiet", ref) !== null,
  );
}

export function mustGit(folder: string, ...args: string[]): string {
  return must(folder, args).answer;
}

/**
 * The names as git holds them: without `-z` it writes one that holds a double quote, a backslash or a control character
 * in quotes and escapes, and that matches no pattern. What a reader is shown of one is the caller's to quote.
 */
export function mustGitNames(folder: string, command: string, ...args: string[]): string[] {
  return namesIn(must(folder, [command, "-z", ...args]).stdout);
}

/** The paths of a commit that are symbolic links, each of which can lead out of the repository. */
export const linksIn = (folder: string, commit: string): string[] =>
  mustGitNames(folder, "ls-tree", "-r", commit).flatMap((entry) =>
    entry.startsWith("120000 ") ? [entry.slice(entry.indexOf("\t") + 1)] : [],
  );

const namesIn = (listed: string): string[] => listed.split("\0").filter((name) => name !== "");

let knowsAttributes: boolean | undefined;

/** By folder: the hash of the empty tree depends on the kind of hash of the repository. */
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
 * Every diff of the plugin takes these: what a reviewer reads, and what says that nothing changed, cannot hang on a
 * file of the change itself or on the person's settings. The attributes are read from an empty tree, since the
 * repository's can call a file of text binary, or have it converted.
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

/** The same for a log of each commit in a range: of a merge, `--cc` shows what it alone does. */
export const commitsArgs = (folder: string, ...args: string[]): string[] => {
  const [attributes = "", , ...options] = diffArgs(folder);
  return [attributes, "log", ...options, "--patch", "--cc", "--reverse", "--format=commit %H%n%n%B", ...args];
};

/** `args` holds the option that has git list names, as `--name-only`. */
export function mustDiffNames(folder: string, ...args: string[]): string[] {
  return namesIn(must(folder, diffArgs(folder, "-z", ...args)).stdout);
}

/**
 * For a program that starts git by itself: the value of `GIT_ATTR_SOURCE` that has it read no attribute of the
 * repository, or null where git is older than 2.41. Such a git ignores the variable and says nothing, so it is asked
 * for the option, which it refuses.
 */
export function attributesPassedOver(folder: string, ask?: typeof tryGit): string | null {
  const tree = emptyTree(folder);
  const passesOver = (by: typeof tryGit): boolean => by(folder, `${ATTRIBUTES}=${tree}`, "version").ok;
  if (ask !== undefined) return passesOver(ask) ? tree : null;
  // The git of the machine is one, whatever the folder.
  knowsAttributes ??= passesOver(tryGit);
  return knowsAttributes ? tree : null;
}

export function tryGit(folder: string, ...args: string[]): GitOutcome {
  const { ok, output } = run(folder, args);
  return { ok, output };
}

/**
 * Has git ask nobody for a password, in the terminal, by its credential manager or in the window that Git for Windows
 * names in SSH_ASKPASS: a session could not answer, and would wait. GIT_ASKPASS and `core.askPass` stay, since a
 * program that the person gave git is where their credentials are, and `ssh` asks for a passphrase only where there is
 * a terminal.
 */
const ASKS_NOBODY = { GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never", SSH_ASKPASS: "" };

/** A push has longer, since it also runs the project's own hook. */
const ORIGIN_MS = 2 * 60 * 1000;
const PUSH_MS = 15 * 60 * 1000;

/**
 * For a git that may wait on a host that does not answer: it is stopped after `limitMs`, and the output then says so.
 */
export function askingOrigin(
  folder: string,
  args: ["fetch" | "ls-remote" | "push", ...string[]],
  limitMs = args[0] === "push" ? PUSH_MS : ORIGIN_MS,
): GitOutcome & { stdout: string } {
  const { ok, output, stdout } = run(folder, args, ASKS_NOBODY, limitMs);
  return { ok, output, stdout };
}

/** Short, since a session waits for it to start. */
const PUBLISHED_MS = 6000;

/**
 * The last commit of the default branch at an address, or null where it does not answer in time. It runs in the
 * plugin's own folder, since the git of a project may send an address elsewhere.
 */
export function publishedHead(address: string, limitMs = PUBLISHED_MS): string | null {
  const result = spawnSync("git", [...GIT_OPTIONS, "ls-remote", "--quiet", "--", address, "HEAD"], {
    cwd: PLUGIN_ROOT,
    encoding: "utf8",
    timeout: limitMs,
    stdio: ["ignore", "pipe", "ignore"],
    env: { ...hostEnvironment(), ...ASKS_NOBODY },
  });
  return result.status === 0 ? (/^[0-9a-f]+(?=\tHEAD$)/m.exec(result.stdout)?.[0] ?? null) : null;
}

/**
 * What git said, without the credentials that an address may hold, as `https://user:token@host/`: a session reads what
 * a command shows, and its transcript keeps it. What stands between `://` and the last `@` before the next `/` goes,
 * whatever the scheme.
 */
export function withoutCredentials(said: string): string {
  return said.replaceAll(/\b([a-z][a-z0-9+.-]*:\/\/)[^\s/]+@/gi, "$1");
}
