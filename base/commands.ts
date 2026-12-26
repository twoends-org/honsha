// Runs a command of the profile in `sh`, on every system.
import { existsSync } from "node:fs";
import { join, win32 } from "node:path";
import { git } from "./git.ts";
import { hostEnvironment, spawnSync, type SpawnSyncOptionsWithStringEncoding } from "./programs.ts";
import type { Supervised } from "./supervise.ts";

/**
 * The `sh` that comes with git on Windows, which has none of its own, or null where there is none. Git says where it
 * keeps its own programs, `<its folder>/ucrt64/libexec/git-core`, or `mingw64` in an older one: the `sh` of `bin` sets up what the one of
 * `usr/bin` runs, so it comes first.
 */
export function shellBeside(gitPrograms: string, exists: (path: string) => boolean = existsSync): string | null {
  // The paths are of Windows, read as such on whatever system this runs.
  const folder = win32.resolve(gitPrograms, "..", "..", "..");
  const places = [win32.join(folder, "bin", "sh.exe"), win32.join(folder, "usr", "bin", "sh.exe")];
  return places.find((path) => exists(path)) ?? null;
}

/**
 * The command reaches `sh` in this variable, and `sh` reads it from there. As an argument it would not arrive as it
 * is written: on Windows two backslashes in a row come out as one, and a command of one word has its `*` filled in
 * before `sh` sees it.
 */
const COMMAND = "HONSHA_VERIFY_COMMAND";

/**
 * The log reaches `sh` in this variable, and `sh` itself adds to the file. A file that this process opened for it
 * would not do: on Windows what `sh` and its own tools write to such a file is lost, and only what other programs
 * write is kept.
 */
const LOG = "HONSHA_VERIFY_LOG";

const SCRIPT = `exec >>"$${LOG}" 2>&1; eval "$${COMMAND}"`;

/**
 * The shell of the commands: `sh` on every host, so that a command of the profile, written once, holds alike on each
 * machine that runs it, and is the shell that a session tries it in. Null where Windows has none.
 */
export function shellOn(root: string): string | null {
  if (process.platform !== "win32") return "sh";
  const programs = git(root, "--exec-path");
  return programs === null ? null : shellBeside(programs);
}

/** What to do where `shellOn` finds none. */
export const NO_SHELL = "none was found beside git. Tell the person, who installs it";

/** How a command of the profile ended: with a status, or with none, and then whether `sh` started, and what stopped it. */
export type Ended = { status: number } | { status: null; started: boolean; why: string };

/**
 * Runs one command of the profile in `sh`, from the root, and adds what it prints to a file. It is the project's own,
 * so it runs with the host's environment, as `sh` reads it. `shell` is another than the host's in the tests alone.
 * With a `limit`, in milliseconds, `sh` is stopped once it is past, with what it started; and so are they where this
 * process, or on Windows the one that launched it, is ended meanwhile: `supervise.ts` sees to both.
 */
export function runInShell(
  root: string,
  command: string,
  logFile: string,
  { shell = shellOn(root), limit }: { shell?: string | null; limit?: number } = {},
): Ended {
  if (shell === null) return { status: null, started: false, why: `there is no \`sh\` for it: ${NO_SHELL}` };
  const launcher = process.platform === "win32" ? process.ppid : 0;
  const words = [shell, SCRIPT, String(limit ?? 0), String(process.pid), String(launcher)];
  const options: SpawnSyncOptionsWithStringEncoding & { detached: true } = {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    env: { ...hostEnvironment(), [COMMAND]: command, [LOG]: logFile },
    windowsHide: true,
    // On Windows the system ends what this process starts together with it, and the one that is to see its end with them.
    detached: true,
  };
  const { stdout, error } = spawnSync(process.execPath, [join(import.meta.dirname, "supervise.ts"), ...words], options);
  if (error !== undefined) return { status: null, started: false, why: `the shell did not start: ${error.message}` };
  // One that was ended itself says nothing.
  if (stdout === "") return { status: null, started: true, why: "what runs it was ended" };
  const ended = JSON.parse(stdout) as Supervised;
  if (ended.late)
    return {
      status: null,
      started: true,
      why: `it had not ended after ${(limit ?? 0) / 1000} s, and \`sh\` was stopped`,
    };
  if (ended.error !== null) return { status: null, started: false, why: `the shell did not start: ${ended.error}` };
  return ended.status === null ? { status: null, started: true, why: "a signal ended it" } : { status: ended.status };
}
