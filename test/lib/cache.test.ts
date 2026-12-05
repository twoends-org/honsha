import assert from "node:assert/strict";
import { existsSync, lutimesSync, mkdirSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { pruneCache } from "../../src/lib/cache.ts";
import { makeTempDir } from "../helpers/repo.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

test("pruning removes what no run can still use, and keeps the rest", (t) => {
  const dir = makeTempDir(t);
  const now = Date.now();
  const at = (entry: string, ago: number): void => utimesSync(path.join(dir, entry), (now - ago) / 1000, (now - ago) / 1000);
  const folder = (entry: string): void => {
    mkdirSync(path.join(dir, entry), { recursive: true });
  };
  /** A dlx entry whose `pkg` points at `current`, changed `ago` before now. */
  const linked = (entry: string, current: string, ago: number): void => {
    folder(path.join(entry, current));
    const link = path.join(dir, entry, "pkg");
    symlinkSync(path.join(dir, entry, current), link, "junction");
    lutimesSync(link, (now - ago) / 1000, (now - ago) / 1000);
  };

  folder("betterleaks-1.0.0");
  writeFileSync(path.join(dir, "betterleaks-1.0.0", "betterleaks"), "");
  folder("betterleaks-2.0.0");
  folder("pnpm/v12");
  // Reinstalled two hours ago: the install before goes, one begun after the change (still installing) stays.
  linked("pnpm/dlx/reinstalled", "new", 2 * HOUR);
  folder("pnpm/dlx/reinstalled/old");
  folder("pnpm/dlx/reinstalled/installing");
  // Reinstalled ten minutes ago: a run may still use the install before.
  linked("pnpm/dlx/recent", "new", 10 * MINUTE);
  folder("pnpm/dlx/recent/old");
  // Expired past the grace: no run can use it any more, but one may be reinstalling into it now.
  linked("pnpm/dlx/expired", "only", DAY + 2 * HOUR);
  folder("pnpm/dlx/expired/installing");
  // No `pkg`: a first install that failed long ago, and one under way.
  folder("pnpm/dlx/unlinked/failed");
  folder("pnpm/dlx/unlinked/installing");

  at("betterleaks-1.0.0", 8 * DAY);
  at("betterleaks-2.0.0", 6 * DAY);
  at("pnpm", 30 * DAY);
  at("pnpm/dlx/reinstalled/old", 3 * HOUR);
  at("pnpm/dlx/reinstalled/new", 2 * HOUR + MINUTE);
  at("pnpm/dlx/reinstalled/installing", MINUTE);
  at("pnpm/dlx/recent/old", 2 * HOUR);
  at("pnpm/dlx/expired/only", DAY + 3 * HOUR);
  at("pnpm/dlx/expired/installing", MINUTE);
  at("pnpm/dlx/unlinked/failed", 2 * DAY);
  at("pnpm/dlx/unlinked/installing", MINUTE);

  const removed = pruneCache(dir, now).map((entry) => path.relative(dir, entry).split(path.sep).join("/"));
  assert.deepEqual(removed.toSorted(), [
    "betterleaks-1.0.0",
    "pnpm/dlx/expired/only",
    "pnpm/dlx/expired/pkg",
    "pnpm/dlx/reinstalled/old",
    "pnpm/dlx/unlinked/failed",
  ]);
  for (const entry of removed) assert.equal(existsSync(path.join(dir, entry)), false, entry);
  const inUse = ["pnpm/dlx/reinstalled/pkg/", "pnpm/dlx/reinstalled/installing", "pnpm/dlx/recent/old", "pnpm/dlx/expired/installing", "pnpm/dlx/unlinked/installing"];
  for (const kept of ["betterleaks-2.0.0", "pnpm/v12", ...inUse]) {
    assert.equal(existsSync(path.join(dir, kept)), true, kept);
  }
});

test("a missing cache folder has nothing to prune", (t) => {
  assert.deepEqual(pruneCache(path.join(makeTempDir(t), "none"), Date.now()), []);
});
