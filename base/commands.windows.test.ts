import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { PROGRAMS_IMPORT, hanging, until } from "./commands-testing.ts";
import { runInShell } from "./commands.ts";
import { PLUGIN_ROOT } from "./paths.ts";
import { isThere, spawn } from "./programs.ts";
import { isolateGit, joinedProject, temporaryFolder } from "./testing.ts";

isolateGit();

const START = join(PLUGIN_ROOT, "base", "start.mjs");

/** `words` starts `honsha verify`, on a command that hangs. */
async function verifyEndsWithItsStarter(words: (repository: string) => string[]): Promise<void> {
  const { command, file } = hanging();
  const repository = joinedProject({ verify: [command] });
  const started = spawn(process.execPath, words(repository), { cwd: repository, stdio: "ignore" });
  await until(() => existsSync(file), "the command did not start");
  const pid = Number(readFileSync(file, "utf8"));
  assert.ok(isThere(pid));
  started.kill("SIGKILL");
  await until(() => !isThere(pid), "the command goes on alone");
}

test("a command of the profile ends, with what it started, where `honsha` is ended while it runs", async () => {
  await verifyEndsWithItsStarter(() => [START, "cli", "verify"]);
});

test(
  "on Windows it ends too where only what launched `honsha` is ended",
  { skip: process.platform === "win32" ? false : "a launcher elsewhere may end before what it started" },
  async () => {
    const launcher = join(temporaryFolder(), "launch.mjs");
    writeFileSync(
      launcher,
      `import { spawnSync } from ${PROGRAMS_IMPORT};\nspawnSync(process.execPath, process.argv.slice(2), { stdio: "ignore" });\n`,
    );
    await verifyEndsWithItsStarter(() => [launcher, START, "cli", "verify"]);
  },
);

test("a command whose time is past ends with what it started", async () => {
  const { command, file } = hanging();
  const folder = temporaryFolder();
  const ended = runInShell(joinedProject(), command, join(folder, "log"), { limitMs: 10_000 });
  assert.deepEqual(ended, { status: null, started: true, why: "it had not ended after 10 s, and `sh` was stopped" });
  assert.ok(existsSync(file), "the command did not start");
  const pid = Number(readFileSync(file, "utf8"));
  await until(() => !isThere(pid), "the command goes on alone");
});
