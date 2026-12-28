import assert from "node:assert/strict";
import { test } from "node:test";
import { PLUGIN_ROOT } from "../base/paths.ts";
import { spawnSync } from "../base/programs.ts";
import { runProgram } from "./linux.ts";

test("a program that does not end in its time is ended, whatever it does when asked to, and what it started is not waited for", () => {
  // As docker does, whose words for Docker Desktop are a program of their own.
  const holds =
    "require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 20_000)'], { stdio: 'inherit', detached: true, windowsHide: true });";
  const began = Date.now();
  const stays = "process.on('SIGTERM', () => {}); setTimeout(() => {}, 60_000);";
  const { status } = runProgram(process.execPath, ["-e", holds + stays], { limitMs: 1000, quiet: true });
  assert.equal(status, null);
  assert.ok(Date.now() - began < 15_000);
});

function stderrShown(lastArgument: string): string {
  const script = `import { runProgram } from "./dev/linux.ts"; runProgram(process.execPath, ["-e", "console.error('why')"], ${lastArgument});`;
  const { status, stderr } = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    cwd: PLUGIN_ROOT,
    encoding: "utf8",
  });
  assert.equal(status, 0);
  return stderr;
}

test("what a program says of its errors is shown, but where it is asked in quiet", () => {
  assert.deepEqual([stderrShown("{}"), stderrShown("{ quiet: true }")], ["why\n", ""]);
});
