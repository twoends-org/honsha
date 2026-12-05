// Keeps the kit's download cache (paths.ts) from growing. pnpm never removes the install folder that an expired or
// reinstalled dlx entry leaves beside the new one, and a tool's old versions stay after its pin changes. pnpm's own
// way, `pnpm store prune`, also prunes the user's shared store and spares no run in progress, so the kit prunes by age.
//
// Nothing a run may still use goes: a run of a cached tool ends within GRACE_MS (every dlx call times out after 10
// minutes), and pnpm reuses a dlx entry for DLX_MAX_AGE_MINUTES after its `pkg` link last changed.
import { lstatSync, readdirSync, readlinkSync, rmSync } from "node:fs";
import path from "node:path";
import { errnoCode } from "./exec.ts";

/** How long pnpm reuses a dlx entry; the kit passes it, so a user setting cannot outlast the rule below. */
export const DLX_MAX_AGE_MINUTES = 1_440;
const GRACE_MS = 60 * 60_000;
/** A downloaded tool's folder unused this long goes; each use touches it (verify/secrets.ts). */
const UNUSED_MS = 7 * 24 * 60 * 60_000;

/** Removes from the cache folder what no run can still use, and returns the removed paths. */
export function pruneCache(dir: string, now: number): string[] {
  const removed = [
    ...children(dir).filter((entry) => path.basename(entry) !== "pnpm" && now - mtime(entry) > UNUSED_MS),
    ...children(path.join(dir, "pnpm", "dlx")).flatMap((entry) => staleInstalls(entry, now)),
  ];
  for (const entry of removed) rmSync(entry, { recursive: true, force: true, maxRetries: 3 });
  return removed;
}

/**
 * In an entry without `pkg`, or expired past the grace, what is older than the grace: a run reinstalling into it
 * writes a new folder now. Else, past the grace, the installs made before `pkg` last changed.
 */
function staleInstalls(entry: string, now: number): string[] {
  const link = path.join(entry, "pkg");
  const pkg = lstatSync(link, { throwIfNoEntry: false });
  if (pkg === undefined || now - pkg.mtimeMs > DLX_MAX_AGE_MINUTES * 60_000 + GRACE_MS)
    return children(entry).filter((install) => now - mtime(install) > GRACE_MS);
  if (now - pkg.mtimeMs <= GRACE_MS) return [];
  const target = gone(() => readlinkSync(link));
  if (target === undefined) return [];
  const kept = [link, path.join(entry, path.basename(target))];
  return children(entry).filter((install) => !kept.includes(install) && mtime(install) < pkg.mtimeMs);
}

// Another session's verify may prune the same cache at the same time: what it removed first counts as pruned.
function children(dir: string): string[] {
  return gone(() => readdirSync(dir).map((name) => path.join(dir, name))) ?? [];
}

/** The entry's mtime; NaN, which no age test passes, once it is gone. */
function mtime(entry: string): number {
  return lstatSync(entry, { throwIfNoEntry: false })?.mtimeMs ?? Number.NaN;
}

function gone<T>(read: () => T): T | undefined {
  try {
    return read();
  } catch (error) {
    if (error instanceof Error && errnoCode(error) === "ENOENT") return undefined;
    throw error;
  }
}
