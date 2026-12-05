// Where the kit, the per-host folders and temporary folders live. Paths inside a repository are always POSIX and
// relative.
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** The kit's root folder: the plugin root when installed, the repository root in development. */
export const KIT_ROOT: string = fileURLToPath(new URL("../../", import.meta.url));

export function kitPath(...segments: string[]): string {
  return path.join(KIT_ROOT, ...segments);
}

/**
 * Honsha's folder on this host, outside every repository: the timers' shim, host.json, doctor's last context check
 * and, by default, the private names list.
 */
export function hostDir(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): string {
  if (platform === "win32")
    return path.join(nonEmpty(env["LOCALAPPDATA"]) ?? path.join(os.homedir(), "AppData", "Local"), "honsha");
  return path.join(nonEmpty(env["XDG_CONFIG_HOME"]) ?? path.join(os.homedir(), ".config"), "honsha");
}

/** The folder for downloaded tools, outside every repository: the user's cache (on Windows, inside hostDir). */
export function cacheDir(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): string {
  if (platform === "win32") return path.join(hostDir(env, platform), "cache");
  return path.join(nonEmpty(env["XDG_CACHE_HOME"]) ?? path.join(os.homedir(), ".cache"), "honsha");
}

/** Claude Code's user folder: CLAUDE_CONFIG_DIR when set, else ~/.claude. */
export function claudeDir(env: NodeJS.ProcessEnv = process.env): string {
  return nonEmpty(env["CLAUDE_CONFIG_DIR"]) ?? path.join(os.homedir(), ".claude");
}

/** Runs `body` in a new folder inside `parent` (the system's temporary folder), and removes the folder afterwards. */
export async function withTempDir<T>(
  prefix: string,
  body: (dir: string) => Promise<T>,
  parent: string = os.tmpdir(),
): Promise<T> {
  const dir = mkdtempSync(path.join(parent, prefix));
  try {
    return await body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Converts a native path to POSIX separators. */
export function toPosix(p: string): string {
  return p.split(path.sep).join("/");
}

/** An environment variable that is set to something: an empty one counts as unset. */
export function nonEmpty(value: string | undefined): string | undefined {
  return value === "" ? undefined : value;
}
