import assert from "node:assert/strict";
import { once } from "node:events";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { hanging, until } from "./commands-testing.ts";
import { shellOn } from "./commands.ts";
import { PLUGIN_ROOT } from "./paths.ts";
import { isThere, spawn } from "./programs.ts";
import { isolateGit, temporaryFolder } from "./testing.ts";

isolateGit();

test("what sees to the end of a command has no parent to be ended with, and what it says is waited for all the same", async () => {
  // Who interrupts a command may end all that descends from it, which does not reach what the `sh` of git started.
  const folder = temporaryFolder();
  const [begun, go] = [join(folder, "begun"), join(folder, "go")].map((path) => path.replaceAll("\\", "/"));
  const script = `touch "${begun}"; until [ -e "${go}" ]; do sleep 0.1; done; exit 3`;
  const words = [shellOn(folder) ?? assert.fail("no sh"), script, "0", String(process.pid), "0", ""];
  const first = spawn(process.execPath, [join(PLUGIN_ROOT, "base", "supervise.ts"), ...words], {
    stdio: ["ignore", "pipe", "ignore"],
  });
  let said = "";
  first.stdout.on("data", (data) => (said += String(data)));
  const all = once(first, "close");
  try {
    await until(() => existsSync(begun ?? "") && first.exitCode === 0, "the first process stays with the command");
    assert.equal(said.trim(), "");
  } finally {
    writeFileSync(go ?? "", "");
  }
  await all;
  assert.deepEqual(JSON.parse(said), { status: 3, late: false, stopped: false, error: null });
});

test("a command ends where nobody reads how it ended, though the number of who asked is still taken", async () => {
  const { command, file } = hanging();
  const words = [shellOn(temporaryFolder()) ?? assert.fail("no sh"), command, "0", String(process.pid), "0", ""];
  const first = spawn(process.execPath, [join(PLUGIN_ROOT, "base", "supervise.ts"), ...words], {
    stdio: ["ignore", "pipe", "ignore"],
  });
  await until(() => existsSync(file), "the command did not start");
  const pid = Number(readFileSync(file, "utf8"));
  first.stdout.destroy();
  await until(() => !isThere(pid), "the command goes on alone");
});

test("what sees to the end of a command opens no window: it has no console for a program that it starts to share", () => {
  const starts = readFileSync(join(PLUGIN_ROOT, "base", "supervise.ts"), "utf8")
    .split(/\bspawn(?:Sync)?\(/)
    .slice(1);
  assert.equal(starts.length, 4);
  for (const start of starts) assert.match(start.split(");")[0] ?? "", /windowsHide: true/);
});
