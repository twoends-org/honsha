import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { PROGRAMS_IMPORT, hanging, until } from "./commands-testing.ts";
import { runInShell, Stopped } from "./commands.ts";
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

test("a command ends with what it started once the file that stops it is there, and is said not to have failed", async () => {
  // The program that hangs writes this file as it starts, and so stops itself.
  const { command, file } = hanging();
  const log = join(temporaryFolder(), "log");
  assert.throws(() => runInShell(joinedProject(), command, log, { stopAt: file }), Stopped);
  const pid = Number(readFileSync(file, "utf8"));
  await until(() => !isThere(pid), "the command goes on alone");
  assert.deepEqual(runInShell(joinedProject(), "exit 3", log, { stopAt: join(temporaryFolder(), "none") }), {
    status: 3,
  });
});

test("so does what a script started, and a script of a program that a script started", async () => {
  const { command, file } = hanging();
  const folder = temporaryFolder().replaceAll("\\", "/");
  // As `npm` and `pnpm` are started: a script of `sh`, which gives its place to Node.js, which starts `sh` again.
  writeFileSync(join(folder, "last"), `${command}\nexit 0\n`);
  writeFileSync(join(folder, "inner"), `sh "${folder}/last"\nexit 0\n`);
  writeFileSync(
    join(folder, "between.mjs"),
    `import { spawnSync } from ${PROGRAMS_IMPORT};\nspawnSync("sh", ["${folder}/inner"], { stdio: "ignore" });\n`,
  );
  writeFileSync(join(folder, "outer"), `exec node "${folder}/between.mjs"\n`);
  const script = `sh "${folder}/outer"; exit 0`;
  assert.throws(() => runInShell(joinedProject(), script, join(folder, "log"), { stopAt: file }), Stopped);
  // A program that was ended may be there for some hundredths of a second more.
  const pid = Number(readFileSync(file, "utf8"));
  await until(() => !isThere(pid), "the command goes on alone");
});

/** `started` is the script that starts the command that hangs, by the name `COMMAND`. */
async function endsWith(started: string): Promise<void> {
  const { command, file } = hanging();
  const script = started.replace("COMMAND", command);
  const log = join(temporaryFolder(), "log");
  assert.throws(() => runInShell(joinedProject(), script, log, { stopAt: file }), Stopped);
  const pid = Number(readFileSync(file, "utf8"));
  await until(() => !isThere(pid), "the command goes on alone");
}

// `timeout` begins a group of its own.
test("so does what `timeout` runs", () => endsWith("timeout 60 COMMAND; exit 0"));

test("so does what `timeout` runs where who started it has ended", () =>
  endsWith("sh -c 'timeout 60 COMMAND &'; sleep 60"));

test("no command is started once the file that stops it is there", () => {
  const folder = temporaryFolder().replaceAll("\\", "/");
  const begun = `${folder}/begun`;
  const command = `touch "${begun}"`;
  assert.throws(() => runInShell(joinedProject(), command, join(folder, "log"), { stopAt: folder }), Stopped);
  assert.ok(!existsSync(begun));
});

test("a command whose time is past ends with what it started", async () => {
  const { command, file } = hanging();
  const folder = temporaryFolder();
  const ended = runInShell(joinedProject(), command, join(folder, "log"), { limitMs: 10_000 });
  assert.deepEqual(ended, { status: null, started: true, why: "it had not ended after 10 s, and `sh` was stopped" });
  assert.ok(existsSync(file), "the command did not start");
  const pid = Number(readFileSync(file, "utf8"));
  await until(() => !isThere(pid), "the command goes on alone");
});
