// Programs that go on beside each other, while the command that needs their answers waits for the next one to end. The
// plugin waits for whatever it starts, and a process that waits hears of nothing: so a thread starts them, and hands
// over what each gave. The same file is the thread.

import type { ExecFileException } from "node:child_process";
import {
  isMainThread,
  MessageChannel,
  type MessagePort,
  receiveMessageOnPort,
  Worker,
  workerData,
} from "node:worker_threads";
import { execFile, type SpawnSyncReturns } from "./programs.ts";

/** Which program, with its first arguments, and where it runs. */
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
  /** Nothing is waited for any more. */
  close(): void;
}

interface Held {
  program: Program;
  port: MessagePort;
  /** How many ended. */
  count: Int32Array<SharedArrayBuffer>;
}

interface Start {
  id: number;
  args: string[];
  limitMs: number;
}

/** In the form of `spawnSync`. An error is cloned as a plain one, so its code goes beside it. */
interface Told {
  id: number;
  ended: Ended;
  code: string | null;
}

export function besideOf(program: Program): Beside {
  const { port1: port, port2 } = new MessageChannel();
  const count = new Int32Array(new SharedArrayBuffer(4));
  const thread = new Worker(new URL(import.meta.url), {
    workerData: { program, port: port2, count } satisfies Held,
    transferList: [port2],
  });
  // A thread that does not end is not to hold the command.
  thread.unref();
  let taken = 0;
  return {
    start: (id, args, limitMs) => port.postMessage({ id, args, limitMs } satisfies Start),
    next(limitMs) {
      Atomics.wait(count, 0, taken, limitMs);
      const told = (receiveMessageOnPort(port) as { message: Told } | undefined)?.message;
      if (told === undefined) return null;
      taken += 1;
      const { id, ended, code } = told;
      return {
        id,
        ended: code === null ? ended : { ...ended, error: Object.assign(new Error(ended.stderr), { code }) },
      };
    },
    close() {
      port.close();
      void thread.terminate();
    },
  };
}

function toldOf(id: number, error: ExecFileException | null, stdout: string, stderr: string): Told {
  // With a number the program ended by itself, and with none it was ended or never started.
  if (error === null || typeof error.code === "number")
    return { id, ended: { status: Number(error?.code ?? 0), stdout, stderr }, code: null };
  const code = error.code ?? (error.killed === true ? "ETIMEDOUT" : "");
  return { id, ended: { status: null, stdout: "", stderr: error.message }, code };
}

if (!isMainThread) {
  const { program, port, count } = workerData as Held;
  const [file, ...first] = program.command;
  port.on("message", ({ id, args, limitMs }: Start) => {
    const options = { cwd: program.cwd, env: program.env, timeout: limitMs, windowsHide: true };
    const child = execFile(file, [...first, ...args], { ...options, encoding: "utf8" }, (error, stdout, stderr) => {
      port.postMessage(toldOf(id, error, stdout, stderr));
      Atomics.add(count, 0, 1);
      Atomics.notify(count, 0);
    });
    // As one that is started with nothing to read.
    child.stdin?.end();
  });
}
