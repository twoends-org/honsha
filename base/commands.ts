// Runs a command of the profile in `sh`, on every system.
import { existsSync } from "node:fs";
import { join, win32 } from "node:path";
import { git } from "./git.ts";
import { hostEnvironment, spawnSync } from "./programs.ts";
import type { Supervised } from "./supervise.ts";

/**
 * Windows has no `sh` of its own: this is the one that comes with git, whose programs lie in `ucrt64/libexec/git-core`
 * of its folder, or `mingw64` in an older one. The `sh` of `bin` comes first, since it sets up what the one of
 * `usr/bin` runs.
 */
export function shellBeside(gitPrograms: string, exists: (path: string) => boolean = existsSync): string | null {
  // The paths are of Windows, read as such on whatever system this runs.
  const folder = win32.resolve(gitPrograms, "..", "..", "..");
  const places = [win32.join(folder, "bin", "sh.exe"), win32.join(folder, "usr", "bin", "sh.exe")];
  return places.find((path) => exists(path)) ?? null;
}

/**
 * The command is given in a variable, since an argument would not arrive as it is written: on Windows two backslashes
 * in a row come out as one, and a command of one word has its `*` filled in before `sh` sees it.
 */
const COMMAND = "HONSHA_VERIFY_COMMAND";

/**
 * `sh` itself adds to the log: where this process opened the file for it, on Windows what `sh` and its own tools write
 * would be lost, and only what other programs write kept.
 */
const LOG = "HONSHA_VERIFY_LOG";

const SCRIPT = `exec >>"$${LOG}" 2>&1; eval "$${COMMAND}"`;

/**
 * `sh` on every host, so that a command of the profile, written once, holds alike on each machine. Null where Windows
 * has none.
 */
export function shellOn(root: string): string | null {
  if (process.platform !== "win32") return "sh";
  const programs = git(root, "--exec-path");
  return programs === null ? null : shellBeside(programs);
}

export const NO_SHELL = "none was found beside git. Tell the person, who installs it";

export type Ended = { status: number } | { status: null; started: boolean; why: string };

/** Thrown where a command was ended, or not started, because the file that it is to stop at is there. */
export class Stopped extends Error {}

/**
 * The command is the project's own, so it runs with the host's environment. Past `limitMs`, `sh` is stopped with what it
 * started, and so it is where this process, or on Windows the one that launched it, is ended meanwhile. So it is too once
 * there is a file at `stopAt`: another process asks for it so, since the number by which it knows this one may be another
 * program's by then.
 */
export function runInShell(
  root: string,
  command: string,
  logFile: string,
  { shell = shellOn(root), limitMs, stopAt = "" }: { shell?: string | null; limitMs?: number; stopAt?: string } = {},
): Ended {
  if (shell === null) return { status: null, started: false, why: `there is no \`sh\` for it: ${NO_SHELL}` };
  // It is looked for once a second while the command runs, and most commands that take less follow others.
  if (stopAt !== "" && existsSync(stopAt)) throw new Stopped(`${command} was not started`);
  const launcher = process.platform === "win32" ? process.ppid : 0;
  const words = [shell, SCRIPT, String(limitMs ?? 0), String(process.pid), String(launcher), stopAt];
  const { stdout, error } = spawnSync(process.execPath, [join(import.meta.dirname, "supervise.ts"), ...words], {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    env: { ...hostEnvironment(), [COMMAND]: command, [LOG]: logFile },
    windowsHide: true,
  });
  if (error !== undefined) return { status: null, started: false, why: `the shell did not start: ${error.message}` };
  // A supervisor that was ended itself says nothing.
  if (stdout.trim() === "") return { status: null, started: true, why: "what runs it was ended" };
  const ended = JSON.parse(stdout) as Supervised;
  if (ended.stopped) throw new Stopped(`${command} was stopped before its end`);
  if (ended.late)
    return {
      status: null,
      started: true,
      why: `it had not ended after ${(limitMs ?? 0) / 1000} s, and \`sh\` was stopped`,
    };
  if (ended.error !== null) return { status: null, started: false, why: `the shell did not start: ${ended.error}` };
  return ended.status === null ? { status: null, started: true, why: "a signal ended it" } : { status: ended.status };
}
