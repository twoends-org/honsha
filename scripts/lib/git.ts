// The one place that starts git.

import { execFileSync } from "node:child_process";

/**
 * Runs git in `folder` and returns what it printed, trimmed, or null when git ends with an error: the callers ask
 * questions whose answer may be "no". A git that cannot be started is an error of the host, and is thrown.
 */
export function git(folder: string, ...args: string[]): string | null {
  try {
    return execFileSync("git", args, { cwd: folder, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch (error) {
    if ((error as { code?: unknown }).code === "ENOENT") throw new Error("git was not found on PATH");
    return null;
  }
}
