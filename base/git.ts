// The one place that starts git.

import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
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
const RUN_HOOKS = new Set(["commit", "merge", "push", "switch"]);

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
 * What git takes for the source of the attributes, so that it reads none of the repository's, or null where it is older
 * than 2.41. Such a git ignores `GIT_ATTR_SOURCE` and says nothing, so it is asked for the option, which it refuses.
 */
export function attributesPassedOver(folder: string, ask?: typeof tryGit): string | null {
  const tree = emptyTree(folder);
  const passesOver = (by: typeof tryGit): boolean => by(folder, `${ATTRIBUTES}=${tree}`, "version").ok;
  if (ask !== undefined) return passesOver(ask) ? tree : null;
  // The git of the machine is one, whatever the folder.
  knowsAttributes ??= passesOver(tryGit);
  return knowsAttributes ? tree : null;
}

export interface GitApart {
  folder: string;
  /** For whatever starts a git there: it also takes away what the process's own says of the repository. */
  environment: NodeJS.ProcessEnv;
  /** What `git log` takes there to show the commits asked for. */
  log: string[];
  /** Each git that a function of this file starts there is stopped after it. */
  limitMs: number;
}

/**
 * By itself `git log` shows nothing of a merge. With the second it shows what a merge of two branches holds beside what
 * git joins by itself, and still nothing of a merge of more.
 */
const WHOLE = ["--full-history", "--diff-merges=remerge"];

/**
 * Makes a git folder that shows the commits of a repository that are asked for, `<base>..HEAD`, or else all, whatever the
 * settings and the attributes say, be they the clone's, the person's or the repository's. One that a run cut short left
 * there goes. Of the attributes, a git from 2.43 on may read there those of the last commit, but for `GIT_ATTR_SOURCE`,
 * which it knows; an older one reads none. Nothing is taken out there, so it may hold a name that some disk does not take.
 * A file under a new name is shown whole, since nobody may have read it under the old one; but git still joins the two
 * branches of a merge by the files' new names, or it would show as the merge's own what a branch holds.
 */
export function gitApart(root: string, folder: string, limitMs: number, commits?: string): GitApart {
  // All in one question, since on Windows git takes long to start.
  const named = ["--git-path", "objects", "--git-path", "shallow", "--show-object-format", "--local-env-vars"];
  const range = commits === undefined ? [] : [commits];
  const answer = mustGit(root, "rev-parse", "--path-format=absolute", ...named, ...range).split("\n");
  const [objects = "", shallow = "", format = "", ...more] = answer;
  const own = more.filter((line) => line.startsWith("GIT_") && !line.includes("ALTERNATE"));
  const listed = commits === undefined ? mustGit(root, "rev-list", "--no-walk", "--all").split("\n") : more;
  const tips = listed.filter((line) => /^\^?[0-9a-f]+$/.test(line));
  // A partial clone, which marks what its remote gave it, asks there for what it lacks: this folder knows no remote.
  const packs = join(objects, "pack");
  if (existsSync(packs) && readdirSync(packs).some((name) => name.endsWith(".promisor")))
    run(root, ["log", ...WHOLE, "--shortstat", "--format=", commits ?? "--all"], ASKS_NOBODY, limitMs);

  rmSync(folder, { recursive: true, force: true, maxRetries: 10 });
  for (const each of ["refs", "info", "objects/info"]) mkdirSync(join(folder, each), { recursive: true });
  writeFileSync(join(folder, "HEAD"), "ref: refs/heads/none\n");
  writeFileSync(
    join(folder, "config"),
    `[core]\n\trepositoryformatversion = 1\n\tbare = true\n\tattributesFile = /dev/null\n\tquotePath = false\n\tprotectNTFS = false\n[color]\n\tdiff = false\n[diff]\n\trenames = false\n[merge]\n\trenames = true\n[extensions]\n\tobjectFormat = ${format}\n`,
  );
  writeFileSync(join(folder, "objects/info/alternates"), `${objects}\n`);
  if (existsSync(shallow)) copyFileSync(shallow, join(folder, "shallow"));
  if (commits === undefined) {
    const refs = tips.map((tip, at) => `${tip} refs/heads/${at}\n`);
    writeFileSync(join(folder, "packed-refs"), refs.join(""));
  }
  return {
    folder,
    limitMs,
    environment: {
      ...Object.fromEntries(own.map((name) => [name, undefined])),
      GIT_DIR: folder,
      GIT_ATTR_SOURCE: emptyTree(root),
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_ATTR_NOSYSTEM: "1",
    },
    log: [...WHOLE, ...(commits === undefined ? ["--all"] : tips)],
  };
}

function mustApart(
  { folder, environment, limitMs }: GitApart,
  args: string[],
  { from = "ignore", to = "pipe", input }: { from?: "ignore" | number; to?: "pipe" | number; input?: string },
): Buffer {
  const { status, stdout, stderr, error } = spawnSync("git", [...GIT_OPTIONS, ...args], {
    cwd: folder,
    stdio: [input === undefined ? from : "pipe", to, "pipe"],
    input,
    maxBuffer: Infinity,
    timeout: limitMs,
    env: { ...hostEnvironment(), ...environment },
  });
  if (status !== 0) throw new Error(`git ${args[0]} failed: ${error?.message ?? stderr.toString().trim()}`);
  return stdout;
}

/** Writes in a file what each of the commits changes, since it may be more than a process can hold. */
export function writePatches(apart: GitApart, file: string, ...args: string[]): void {
  const out = openSync(file, "w");
  try {
    mustApart(apart, ["log", "--patch", ...args, ...apart.log], { to: out });
  } finally {
    closeSync(out);
  }
}

/** Puts in the folder, and not in the repository, what a file says as `git fast-import` reads it. */
export function importInto(apart: GitApart, file: string): void {
  const stream = openSync(file, "r");
  try {
    mustApart(apart, ["fast-import", "--quiet"], { from: stream });
  } finally {
    closeSync(stream);
  }
}

/** So much of the repository's files is held at once, but for one that is larger by itself. */
const HELD_BYTES = 64 * 1024 * 1024;

/** GitHub takes no larger file, and one that packs into little can be made to fill the memory. */
export const LARGEST_BYTES = 100 * 1024 * 1024;

/** What each of these hashes of a file stands for, in their order, or null where it is too large. */
export function* contentsOf(
  apart: GitApart,
  hashes: string[],
  { heldBytes = HELD_BYTES, largestBytes = LARGEST_BYTES } = {},
): Generator<Buffer | null> {
  if (hashes.length === 0) return;
  const asking = (option: string, asked: string[]): Buffer =>
    mustApart(apart, ["cat-file", option], { input: asked.map((hash) => `${hash}\n`).join("") });
  const sizes = asking("--batch-check=%(objectsize)", hashes).toString().trim().split("\n").map(Number);
  if (sizes.some(Number.isNaN)) throw new Error("the repository lacks a file that a commit names");
  let first = 0;
  while (first < hashes.length) {
    let [end, held] = [first + 1, sizes[first] ?? 0];
    if (held > largestBytes) {
      yield null;
      first = end;
      continue;
    }
    const most = Math.min(heldBytes, largestBytes);
    while (end < hashes.length && held + (sizes[end] ?? 0) <= most) held += sizes[end++] ?? 0;
    // By this form git writes the end of a line before each file, and one after it.
    const answer = asking("--batch=", hashes.slice(first, end));
    let at = 1;
    for (const size of sizes.slice(first, end)) {
      yield answer.subarray(at, at + size);
      at += size + 2;
    }
    first = end;
  }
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
