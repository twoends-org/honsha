// Holds a command to one run at a time, by a file with the number of the process that runs it.

import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { isThere } from "./programs.ts";
import { slashes } from "./text.ts";

/** A run that was ended leaves its file, so the process is looked for too. */
export function isRunning(file: string): boolean {
  const pid = existsSync(file) ? Number(readFileSync(file, "utf8")) : 0;
  return pid > 0 && isThere(pid);
}

/** `refusal` says what runs already. The error names the file too, since the number may be another program's by now. */
export function runAlone<T>(file: string, refusal: string, run: () => T): T {
  const refused = `${refusal}. Where nothing runs them, take ${slashes(file)} away`;
  if (isRunning(file)) throw new Error(refused);
  if (existsSync(file)) rmSync(file, { force: true });
  try {
    writeFileSync(file, String(process.pid), { flag: "wx" });
  } catch (error) {
    // Another run began since.
    if ((error as NodeJS.ErrnoException).code === "EEXIST") throw new Error(refused, { cause: error });
    throw error;
  }
  try {
    return run();
  } finally {
    rmSync(file, { force: true });
  }
}
