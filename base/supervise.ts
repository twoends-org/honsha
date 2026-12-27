// Runs one command of the profile for `runInShell`, which only waits: this process ends the command, with all that it
// started, once its time is past or `honsha` is gone, since a suite that hangs would hold the machine's files for days.
// Whoever interrupts `honsha` on Windows ends all that descends from it, so this process is started by another, which
// leaves at once.

import { hostEnvironment, isThere, spawn, spawnSync } from "./programs.ts";

/** Written on stdout as JSON. */
export interface Supervised {
  status: number | null;
  late: boolean;
  /** What kept the shell from starting, or null. */
  error: string | null;
}

const LOOK_EVERY_MS = 1000;

/** Elsewhere than on Windows the program was started as a group of its own, which `-pid` names. */
function endTree(pid: number): void {
  if (process.platform === "win32") {
    // This process has no console to share: without `windowsHide` the program would open a window.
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
 * `launcher` is the process that waits for `honsha`, or 0 where its end says nothing. On Windows a launcher stays for
 * as long as what it started, so where it is gone the command was interrupted.
 */
function supervise(shell: string, script: string, limitMs: number, honsha: number, launcher: number): void {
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
  // `honsha` alone reads this stdout, so a space that cannot be written says that it is gone. Its number would not: an
  // ended process keeps it until whoever started it asks how it ended, and another program may take it then.
  process.stdout.on("error", stop);
  const looks = setInterval(() => {
    process.stdout.write(" ");
    if (launcher === 0 || isThere(launcher)) return;
    // `honsha` goes first: it would take the end of the command for its answer, and write that down.
    if (isThere(honsha)) process.kill(honsha, "SIGKILL");
    stop();
  }, LOOK_EVERY_MS);
  const timer = setTimeout(
    () => {
      late = true;
      if (child.pid !== undefined) endTree(child.pid);
    },
    limitMs === 0 ? 2 ** 31 - 1 : limitMs,
  );
  child.on("error", (error) => say({ status: null, late, error: error.message }));
  child.on("exit", (status) => say({ status: late ? null : status, late, error: null }));
}

const [shell = "", script = "", limitMs = "0", honsha = "0", launcher = "0", apart = ""] = process.argv.slice(2);
if (apart === "") {
  // `honsha` waits for the second all the same, which holds the same stdout.
  const again = [import.meta.filename, ...process.argv.slice(2), "apart"];
  spawn(process.execPath, again, {
    stdio: ["ignore", "inherit", "ignore"],
    env: hostEnvironment(),
    detached: true,
    windowsHide: true,
  }).unref();
} else supervise(shell, script, Number(limitMs), Number(honsha), Number(launcher));
