// Changes a file that more sessions than one may write at once, as those of the person's home, which the sessions of
// every project share.

import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname } from "node:path";
import { refuseLink } from "../../base/files.ts";
import { slashes } from "../../base/text.ts";

/** Between one try and the next: another session holds the file for the time of one write. */
const WAITS_MS = [20, 50, 100, 200, 400, 800];

const sleep = (ms: number): void => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/**
 * Whatever the refusal it is tried again: Windows refuses, in words of its own, a lock that is just being taken away
 * and a file that somebody is reading. Throws the last refusal.
 */
function persist(change: () => void): void {
  for (const ms of WAITS_MS) {
    try {
      return change();
    } catch {
      sleep(ms);
    }
  }
  change();
}

function take(lock: string, file: string): void {
  // On Windows a link that leads nowhere does not count as a file that is there: what it names would be made.
  refuseLink(dirname(lock), lock, "the lock of a file");
  try {
    persist(() => writeFileSync(lock, "", { flag: "wx" }));
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error;
    throw new Error(
      `another session is writing ${slashes(file)}, so nothing was written: run this again. Where none is, one was stopped halfway, and the person takes ${slashes(lock)} away`,
      { cause: error },
    );
  }
}

/**
 * `change` is given what the file holds, or null where it is not there, and nothing is written where it throws. Only one
 * session at a time can make the lock beside the file, which takes the file's place whole, as git's own do: nobody
 * reads half of it, and one that is stopped leaves it as it was. Gives what was written.
 */
export function rewrite(file: string, change: (held: string | null) => string): string {
  mkdirSync(dirname(file), { recursive: true });
  // Where the person keeps the file elsewhere, behind a link, the link stays: one that leads nowhere is refused here, as
  // it would else be taken for a file that is not there yet.
  const isLink = lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink() === true;
  const target = isLink ? realpathSync.native(file) : file;
  const lock = `${target}.lock`;
  take(lock, target);
  try {
    const isThere = existsSync(target);
    const text = change(isThere ? readFileSync(target, "utf8") : null);
    if (isThere) chmodSync(lock, statSync(target).mode);
    writeFileSync(lock, text);
    persist(() => renameSync(lock, target));
    return text;
  } catch (error) {
    rmSync(lock, { force: true });
    throw error;
  }
}
