import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { batches, dlxArgs, pnpm, pnpmInvocation } from "../../src/lib/pnpm.ts";
import { makeTempDir } from "../helpers/repo.ts";

test("a tool's files come in batches whose command line cmd.exe takes, each file once", () => {
  const files = Array.from({ length: 300 }, (_, at) => `C:/kit/src/commands/${"long-".repeat(10)}${at}.ts`);
  const all = batches(files);
  assert.ok(all.length > 1);
  assert.deepEqual(all.flat(), files);
  for (const batch of all) assert.ok(batch.join(" ").length <= 6_000);
  assert.deepEqual(batches(["one.ts"]), [["one.ts"]]);
});

test("dlx holds what it installs to the release age, with no missing publish time, and to the trust policy", () => {
  assert.deepEqual(dlxArgs(["--package=tool@1.0.0", "tool", "--flag"], { XDG_CACHE_HOME: path.join("x", "cache") }), [
    "--silent",
    "dlx",
    "--config.minimumReleaseAge=10080",
    "--config.minimumReleaseAgeIgnoreMissingTime=false",
    "--config.trustPolicy=no-downgrade",
    "--config.dlx-cache-max-age=1440",
    `--config.cache-dir=${path.join("x", "cache", "honsha", "pnpm")}`,
    "--package=tool@1.0.0",
    "tool",
    "--flag",
  ]);
});

test("outside Windows pnpm is started directly", () => {
  assert.deepEqual(pnpmInvocation({}, "linux"), { file: "pnpm", prefix: [] });
});

test("on Windows the JavaScript entry next to pnpm.cmd is started with Node", (t) => {
  const dir = makeTempDir(t);
  writeFileSync(path.join(dir, "pnpm.cmd"), "");
  mkdirSync(path.join(dir, "node_modules", "pnpm", "bin"), { recursive: true });
  const script = path.join(dir, "node_modules", "pnpm", "bin", "pnpm.mjs");
  writeFileSync(script, "");
  assert.deepEqual(pnpmInvocation({ PATH: dir }, "win32"), { file: process.execPath, prefix: [script] });
});

test("on Windows a missing pnpm is a clear error", (t) => {
  assert.throws(() => pnpmInvocation({ PATH: makeTempDir(t) }, "win32"), /pnpm not found/);
});

test("the installed pnpm answers", async () => {
  const result = await pnpm(["--version"]);
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout.trim(), /^\d+\.\d+\.\d+/);
});
