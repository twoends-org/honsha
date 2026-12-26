import assert from "node:assert/strict";
import { once } from "node:events";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { setInterval as every } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { runInShell, shellOn } from "./commands.ts";
import { PLUGIN_ROOT } from "./paths.ts";
import { isThere, spawn } from "./programs.ts";
import { isolateGit, joinedProject, temporaryFolder } from "./testing.ts";

isolateGit();

const START = join(PLUGIN_ROOT, "base", "start.mjs");
/** What the small programs of these tests import to start another, as a script writes it. */
const PROGRAMS = JSON.stringify(pathToFileURL(join(PLUGIN_ROOT, "base", "programs.ts")).href);

/** A program that writes its number in a file and then hangs, by way of one that it starts: the command, and the file. */
function hanging(): { command: string; file: string } {
  const folder = temporaryFolder();
  const program = join(folder, "hang.mjs").replaceAll("\\", "/");
  const file = join(folder, "pid");
  writeFileSync(
    program,
    `import { spawnSync } from ${PROGRAMS};
import { renameSync, writeFileSync } from "node:fs";
if (process.argv[2] === "in") {
  writeFileSync(${JSON.stringify(`${file}.new`)}, String(process.pid));
  renameSync(${JSON.stringify(`${file}.new`)}, ${JSON.stringify(file)});
  setInterval(() => {}, 1000);
} else spawnSync(process.execPath, [import.meta.filename, "in"]);
`,
  );
  return { command: `node "${program}"`, file };
}

/** Waits until something is so, for as long as a slow machine may take. */
async function until(isSo: () => boolean, what: string): Promise<void> {
  const began = Date.now();
  for await (const _ of every(100)) {
    if (isSo()) return;
    assert.ok(Date.now() - began < 20_000, what);
  }
}

/** Starts `honsha verify` on a command that hangs, ends the program that `words` started, and sees the command end. */
async function endsWith(words: (repository: string) => string[]): Promise<void> {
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
  await endsWith(() => [START, "cli", "verify"]);
});

test(
  "on Windows it ends too where only what launched `honsha` is ended",
  { skip: process.platform === "win32" ? false : "a launcher elsewhere may end before what it started" },
  async () => {
    const launcher = join(temporaryFolder(), "launch.mjs");
    writeFileSync(
      launcher,
      `import { spawnSync } from ${PROGRAMS};\nspawnSync(process.execPath, process.argv.slice(2), { stdio: "ignore" });\n`,
    );
    await endsWith(() => [launcher, START, "cli", "verify"]);
  },
);

test("a command whose time is past ends with what it started", async () => {
  const { command, file } = hanging();
  const folder = temporaryFolder();
  const ended = runInShell(joinedProject(), command, join(folder, "log"), { limit: 10_000 });
  assert.deepEqual(ended, { status: null, started: true, why: "it had not ended after 10 s, and `sh` was stopped" });
  assert.ok(existsSync(file), "the command did not start");
  const pid = Number(readFileSync(file, "utf8"));
  await until(() => !isThere(pid), "the command goes on alone");
});

test("what sees to the end of a command has no parent to be ended with, and what it says is waited for all the same", async () => {
  // Who interrupts a command may end all that descends from it, which does not reach what the `sh` of git started.
  const folder = temporaryFolder();
  const [begun, go] = [join(folder, "begun"), join(folder, "go")].map((path) => path.replaceAll("\\", "/"));
  const script = `touch "${begun}"; until [ -e "${go}" ]; do sleep 0.1; done; exit 3`;
  const words = [shellOn(folder) ?? assert.fail("no sh"), script, "0", String(process.pid), "0"];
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
  assert.deepEqual(JSON.parse(said), { status: 3, late: false, error: null });
});

test("a command ends where nobody reads how it ended, though the number of who asked is still taken", async () => {
  const { command, file } = hanging();
  const words = [shellOn(temporaryFolder()) ?? assert.fail("no sh"), command, "0", String(process.pid), "0"];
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
  assert.equal(starts.length, 3);
  for (const start of starts) assert.match(start.split(");")[0] ?? "", /windowsHide: true/);
});
