// Programs that go on beside each other, while the command that needs their answers waits for the next one to end. The
// plugin waits for whatever it starts, and a process that waits hears of nothing: so a thread starts them, and hands
// over what each gave. The same file is the thread.

import {
  isMainThread,
  MessageChannel,
  type MessagePort,
  receiveMessageOnPort,
  Worker,
  workerData,
} from "node:worker_threads";
import { execFile, type ExecFileException, type SpawnSyncReturns } from "./programs.ts";

export interface Program {
  command: [string, ...string[]];
  cwd: string;
  env: NodeJS.ProcessEnv;
}

type Ended = Pick<SpawnSyncReturns<string>, "status" | "stdout" | "stderr" | "error">;

export interface Beside {
  /** Starts the program with these arguments more, and ends it where it takes longer than `limitMs`. */
  start(id: number, args: string[], limitMs: number): void;
  /** Waits for one of those that were started. Null where none ended within `limitMs`. */
  next(limitMs: number): { id: number; ended: Ended } | null;
  /** Ends what is still running. */
  close(): void;
}

interface Held {
  program: Program;
  port: MessagePort;
  endedCount: Int32Array<SharedArrayBuffer>;
}

interface Start {
  id: number;
  args: string[];
  /** A moment, and not a time from the start: a thread that is slow to begin takes none of it anew. */
  until: number;
}

/** In the form of `spawnSync`. An error is cloned as a plain one, so its code goes beside it. */
interface Told {
  id: number;
  ended: Ended;
  code: string | null;
}

/** How long the command waits at its close for the thread to end what still runs. */
const CLOSE_MS = 2000;

export function besideOf(program: Program): Beside {
  const { port1: port, port2 } = new MessageChannel();
  const endedCount = new Int32Array(new SharedArrayBuffer(4));
  const thread = new Worker(new URL(import.meta.url), {
    workerData: { program, port: port2, endedCount } satisfies Held,
    transferList: [port2],
  });
  // A thread that does not end is not to hold the command.
  thread.unref();
  let started = 0;
  let taken = 0;
  function next(limitMs: number): ReturnType<Beside["next"]> {
    Atomics.wait(endedCount, 0, taken, limitMs);
    const told = (receiveMessageOnPort(port) as { message: Told } | undefined)?.message;
    if (told === undefined) return null;
    taken += 1;
    const { id, ended, code } = told;
    return {
      id,
      ended: code === null ? ended : { ...ended, error: Object.assign(new Error(ended.stderr), { code }) },
    };
  }
  return {
    start(id, args, limitMs) {
      started += 1;
      port.postMessage({ id, args, until: Date.now() + limitMs } satisfies Start);
    },
    next,
    close() {
      // A thread that is ended leaves its programs running, so it ends them first.
      if (taken < started) port.postMessage(null);
      const until = Date.now() + CLOSE_MS;
      while (taken < started && next(Math.max(until - Date.now(), 0)) !== null);
      port.close();
      void thread.terminate();
    },
  };
}

function toldOf(id: number, error: ExecFileException | null, stdout: string, stderr: string): Told {
  const code = typeof error?.code === "string" ? error.code : error?.killed === true ? "ETIMEDOUT" : null;
  if (error !== null && code !== null) return { id, ended: { status: null, stdout: "", stderr: error.message }, code };
  // One that somebody else ended has no number.
  const status = error === null ? 0 : typeof error.code === "number" ? error.code : null;
  return { id, ended: { status, stdout, stderr }, code };
}

if (!isMainThread) {
  const { program, port, endedCount } = workerData as Held;
  const [file, ...first] = program.command;
  const children: ReturnType<typeof execFile>[] = [];
  port.on("message", (message: Start | null) => {
    if (message === null) {
      for (const child of children) child.kill();
      return;
    }
    const { id, args, until } = message;
    const tell = (error: ExecFileException | null, stdout = "", stderr = ""): void => {
      port.postMessage(toldOf(id, error, stdout, stderr));
      Atomics.add(endedCount, 0, 1);
      Atomics.notify(endedCount, 0);
    };
    const limitMs = until - Date.now();
    if (limitMs <= 0) {
      tell(Object.assign(new Error("it was not started in time"), { code: "ETIMEDOUT", cmd: file }));
      return;
    }
    const options = { cwd: program.cwd, env: program.env, timeout: limitMs, windowsHide: true };
    try {
      const child = execFile(file, [...first, ...args], { ...options, encoding: "utf8" }, tell);
      children.push(child);
      // As one that is started with nothing to read.
      child.stdin?.end();
    } catch (error) {
      // Some refusals of the system are thrown, and not told as the end of the program.
      tell(error as ExecFileException);
    }
  });
}
