import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { PLUGIN_ROOT } from "../base/paths.ts";
import { spawnSync } from "../base/programs.ts";
import { temporaryFolder } from "../base/testing.ts";

/** Runs one file of tests, of this name, with the reporter alone: how the run ended, and what it says. */
function reported(name: string, tests: string): { status: number | null; said: string } {
  const folder = temporaryFolder();
  mkdirSync(join(folder, "dev"));
  writeFileSync(join(folder, "dev", name), `import { test } from "node:test";\n${tests}\n`);
  const reporter = `--test-reporter=${pathToFileURL(join(PLUGIN_ROOT, "dev", "skipped.ts")).href}`;
  // Node.js runs no tests inside a test but where the variable of the outer run is away.
  const { NODE_TEST_CONTEXT: _outer, ...env } = process.env;
  const { status, stdout } = spawnSync(process.execPath, ["--test", reporter], { cwd: folder, env, encoding: "utf8" });
  return { status, said: stdout };
}

const SKIPPED = 'test("runs", () => {});\ntest("one of the system", { skip: "not here" }, () => {});';

test("a test that the container skips fails the run and is named, but in a file that runs on the machine too", () => {
  const nowhere = reported("a.test.ts", SKIPPED);
  assert.equal(nowhere.status, 1);
  assert.match(
    nowhere.said,
    /^skipped in the container, and run nowhere: .+a\.test\.ts, "one of the system": not here$/m,
  );
  assert.doesNotMatch(nowhere.said, /"runs"/);
  for (const [name, tests] of [
    ["a.windows.test.ts", SKIPPED],
    ["a.test.ts", 'test("runs", () => {});'],
  ] as const) {
    const { status, said } = reported(name, tests);
    assert.equal(status, 0);
    assert.match(said, /^\.+\s*$/);
  }
});

test("a test that fails in the container is told as the dots tell it", () => {
  const { status, said } = reported("a.test.ts", 'test("breaks", () => { throw new Error("why it broke"); });');
  assert.equal(status, 1);
  assert.match(said, /^X\s+Failed tests:[^]+breaks[^]+why it broke/);
  assert.doesNotMatch(said, /run nowhere/);
});
