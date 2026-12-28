// Runs one command of the profile for `runInShell`, which only waits: this process ends the command, with all that it
// started, once its time is past, once another command asks for it by a file, or once `honsha` is gone, since a suite
// that hangs would hold the machine's files for days.
// Whoever interrupts `honsha` on Windows ends all that descends from it, so this process is started by another, which
// leaves at once.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { hostEnvironment, isThere, spawn, spawnSync } from "./programs.ts";

/** Written on stdout as JSON. */
export interface Supervised {
  status: number | null;
  late: boolean;
  stopped: boolean;
  /** What kept the shell from starting, or null. */
  error: string | null;
}

const LOOK_EVERY_MS = 1000;

/** A line for each program that git's `sh` counts: its number for Windows, and its session. */
const SESSIONS =
  'for p in /proc/[0-9]*; do read s < "$p/sid" && read n < "$p/winpid" && echo "$n $s"; done 2>/dev/null';

/** The list takes a tenth of a second. Where it hangs, the command is ended as far as its number leads. */
const LIST_MS = 10_000;

/** Empty where the shell is another than git's, which counts no sessions there. */
function sessionsOn(shell: string): Map<number, string> {
  // This process has no console to share: without `windowsHide` the program would open a window.
  const { stdout } = spawnSync(shell, ["-c", SESSIONS], { encoding: "utf8", timeout: LIST_MS, windowsHide: true });
  return new Map([...(stdout ?? "").matchAll(/^(\d+) (\d+)$/gm)].map(([, pid, at = ""]) => [Number(pid), at]));
}

/**
 * Git's `sh` starts a script, or a program from a script, through a process that leaves at once, so Windows finds no way
 * from the one to the other, as from `sh` to what `npm` runs. The session stays the same for all that one `sh` starts,
 * and is another where a program of Windows starts `sh` again: so each session is ended of which one program was. What
 * a program of Windows left running as it ended goes on, since nothing leads to it.
 */
function endOnWindows(shell: string, pid: number): void {
  const sessions = sessionsOn(shell);
  const ours = new Set<string>();
  const asked = new Set<number>();
  let left = [pid];
  while (left.length > 0) {
    for (const each of left) asked.add(each);
    const numbers = left.flatMap((each) => ["/PID", String(each)]);
    const { stdout } = spawnSync("taskkill", [...numbers, "/T", "/F"], { encoding: "latin1", windowsHide: true });
    // It names each that it ended, in the person's language, beside its parent, whose number may be another's by now.
    for (const each of (stdout ?? "").match(/\d+/g) ?? []) {
      const session = sessions.get(Number(each));
      if (session !== undefined && !isThere(Number(each))) ours.add(session);
    }
    const there = [...sessionsOn(shell)];
    for (const [each, session] of there) sessions.set(each, session);
    left = there.filter(([each, session]) => ours.has(session) && !asked.has(each)).map(([each]) => each);
  }
}

/** After the name in brackets, which may hold any sign, come the state, the parent, the group and the session. */
function sessionInLinux(pid: string): number {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "latin1");
    return Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[3]);
  } catch {
    // It ended meanwhile, or is no process.
    return 0;
  }
}

/** The programs of the session that `pid` began. None where the system does not say it, as macOS. */
const inSession = (pid: number): number[] =>
  existsSync("/proc/self/stat")
    ? readdirSync("/proc")
        .filter((each) => sessionInLinux(each) === pid)
        .map(Number)
    : [];

/** With a minus, a whole group. */
function end(pid: number): void {
  try {
    process.kill(pid, "SIGKILL");
  } catch {
    // It ended meanwhile, or is another user's and goes on.
  }
}

/**
 * The command was started as a group and a session of its own, both with its number. The group is ended first, at once.
 * What left it is in the session still, as what `timeout` runs, which begins a group: on macOS that goes on.
 */
function endElsewhere(pid: number): void {
  end(-pid);
  const asked = new Set<number>();
  let left = inSession(pid);
  while (left.length > 0) {
    for (const each of left) {
      asked.add(each);
      end(each);
    }
    left = inSession(pid).filter((each) => !asked.has(each));
  }
}

/**
 * Ends the command with all that it started, but for what began a session of its own, or runs as another user. What a
 * program of Windows left running as it ended goes on too, and on macOS what began a group of its own.
 */
const endTree = (shell: string, pid: number): void =>
  process.platform === "win32" ? endOnWindows(shell, pid) : endElsewhere(pid);

/**
 * `launcher` is the process that waits for `honsha`, or 0 where its end says nothing. On Windows a launcher stays for
 * as long as what it started, so where it is gone the command was interrupted. `stopAt` is the file that has the command
 * end as soon as it is there, or empty.
 */
function supervise(
  shell: string,
  script: string,
  { limitMs, honsha, launcher, stopAt }: { limitMs: number; honsha: number; launcher: number; stopAt: string },
): void {
  const isWindows = process.platform === "win32";
  const child = spawn(shell, ["-c", script], {
    stdio: "ignore",
    env: hostEnvironment(),
    detached: !isWindows,
    windowsHide: true,
  });
  let late = false;
  let stopped = false;
  const say = (said: Supervised): void => {
    clearInterval(looks);
    clearTimeout(timer);
    process.stdout.write(JSON.stringify(said));
  };
  const endAll = (): void => {
    if (child.pid !== undefined) endTree(shell, child.pid);
  };
  const stop = (): void => {
    endAll();
    process.exit(1);
  };
  // `honsha` alone reads this stdout, so a space that cannot be written says that it is gone. Its number would not: an
  // ended process keeps it until whoever started it asks how it ended, and another program may take it then.
  process.stdout.on("error", stop);
  const looks = setInterval(() => {
    process.stdout.write(" ");
    if (!stopped && stopAt !== "" && existsSync(stopAt)) {
      stopped = true;
      endAll();
    }
    if (launcher === 0 || isThere(launcher)) return;
    // `honsha` goes first: it would take the end of the command for its answer, and write that down.
    if (isThere(honsha)) process.kill(honsha, "SIGKILL");
    stop();
  }, LOOK_EVERY_MS);
  const timer = setTimeout(
    () => {
      late = true;
      endAll();
    },
    limitMs === 0 ? 2 ** 31 - 1 : limitMs,
  );
  child.on("error", (error) => say({ status: null, late, stopped, error: error.message }));
  child.on("exit", (status) => say({ status: late || stopped ? null : status, late, stopped, error: null }));
}

const [shell = "", script = "", limitMs = "0", honsha = "0", launcher = "0", stopAt = "", apart = ""] =
  process.argv.slice(2);
if (apart === "") {
  // `honsha` waits for the second all the same, which holds the same stdout.
  const again = [import.meta.filename, ...process.argv.slice(2), "apart"];
  spawn(process.execPath, again, {
    stdio: ["ignore", "inherit", "ignore"],
    env: hostEnvironment(),
    detached: true,
    windowsHide: true,
  }).unref();
} else {
  const until = { limitMs: Number(limitMs), honsha: Number(honsha), launcher: Number(launcher), stopAt };
  supervise(shell, script, until);
}
