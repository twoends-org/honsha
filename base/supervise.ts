// Runs one command of the profile for `runInShell`, which waits for it with nothing else running, and so cannot end it
// where it is ended itself: a suite of tests would go on alone, and one that hangs would hold the machine's files for days.
// This process stands between the two. Whoever interrupts `honsha` on Windows ends all that descends from it, so this one
// does not: it is started by another, which leaves at once. It ends the command, with all that the command started, once
// `honsha` is gone, or its time is past; and it says on its stdout how the command ended, as JSON.

import { hostEnvironment, isThere, spawn, spawnSync } from "./programs.ts";

/** What the process says: a status, or none, and why. */
export interface Supervised {
  status: number | null;
  /** Whether the time was past. */
  late: boolean;
  /** What kept the shell from starting, or null. */
  error: string | null;
}

/** How often it looks whether the others are there still. */
const EVERY_MS = 1000;

/** Ends a program and what it started. Elsewhere than on Windows these are its group, which it was started as. */
function endTree(pid: number): void {
  if (process.platform === "win32") {
    // This process has no console to share, and a program that is started from it as it is opens a window.
    spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
    return;
  }
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    // It ended meanwhile.
  }
}

/**
 * `honsha` is the process that waits for the command, and `launcher` the one that waits for it, or 0 where its end says
 * nothing: on Windows a launcher stays for as long as what it started, so where it is gone the command was interrupted.
 */
function supervise(shell: string, script: string, limit: number, honsha: number, launcher: number): void {
  const isWindows = process.platform === "win32";
  const child = spawn(shell, ["-c", script], {
    stdio: "ignore",
    env: hostEnvironment(),
    detached: !isWindows,
    windowsHide: true,
  });
  let late = false;
  const say = (said: Supervised): void => {
    clearInterval(looks);
    clearTimeout(timer);
    process.stdout.write(JSON.stringify(said));
  };
  const stop = (): void => {
    if (child.pid !== undefined) endTree(child.pid);
    process.exit(1);
  };
  // `honsha` alone reads this stdout, so a space that cannot be written there says that it is gone. Its number would not:
  // one that ended keeps it until whoever started it asks how, and another program may take it then.
  process.stdout.on("error", stop);
  const looks = setInterval(() => {
    process.stdout.write(" ");
    if (launcher === 0 || isThere(launcher)) return;
    // First the one that would take the end of the command for an answer of it, and write that down.
    if (isThere(honsha)) process.kill(honsha, "SIGKILL");
    stop();
  }, EVERY_MS);
  const timer = setTimeout(
    () => {
      late = true;
      if (child.pid !== undefined) endTree(child.pid);
    },
    limit === 0 ? 2 ** 31 - 1 : limit,
  );
  child.on("error", (error) => say({ status: null, late, error: error.message }));
  child.on("exit", (status) => say({ status: late ? null : status, late, error: null }));
}

const [shell = "", script = "", limit = "0", honsha = "0", launcher = "0", apart = ""] = process.argv.slice(2);
if (apart === "") {
  // `honsha` waits for the second all the same, which holds the same stdout.
  const again = [import.meta.filename, ...process.argv.slice(2), "apart"];
  spawn(process.execPath, again, {
    stdio: ["ignore", "inherit", "ignore"],
    env: hostEnvironment(),
    detached: true,
    windowsHide: true,
  }).unref();
} else supervise(shell, script, Number(limit), Number(honsha), Number(launcher));
