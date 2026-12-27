import assert from "node:assert/strict";
import { existsSync, readdirSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { PLUGIN_ROOT } from "./paths.ts";
import { spawnSync } from "./programs.ts";
import { holding, noRefusal, refusingNewFiles, temporaryFolder } from "./testing.ts";

test("a file of tests leaves no temporary folder behind, the tests' home and a repository among them", () => {
  const shared = pathToFileURL(join(PLUGIN_ROOT, "base", "testing.ts")).href;
  // A file of tests is a process of its own: this one makes a folder and a repository, says where, and ends.
  const script = `
    const { isolateGit, temporaryFolder, temporaryRepository } = await import(${JSON.stringify(shared)});
    isolateGit();
    console.log(JSON.stringify([process.env.HOME, temporaryFolder(), temporaryRepository()]));
  `;
  const run = spawnSync(process.execPath, ["--input-type=module", "--eval", script], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  const folders = JSON.parse(run.stdout) as string[];
  assert.equal(folders.length, 3);
  for (const folder of folders) assert.ok(!existsSync(folder), `${folder} is still there`);
});

test("loading the file starts no scanner, and reading withGitleaks.skip starts gitleaks alone", () => {
  const shared = pathToFileURL(join(PLUGIN_ROOT, "modules", "security", "testing.ts")).href;
  const programs = temporaryFolder();
  const marks = temporaryFolder();
  // A stand-in for each scanner, first on the PATH, which leaves a mark when it starts.
  for (const name of ["gitleaks", "osv-scanner"]) {
    const mark = join(marks, name);
    if (process.platform === "win32") {
      writeFileSync(join(programs, `${name}.cmd`), `@echo off\r\necho ${name} 9.9.9\r\ntype nul > "${mark}"\r\n`);
    } else {
      writeFileSync(join(programs, name), `#!/bin/sh\necho ${name} 9.9.9\n: > '${mark}'\n`, { mode: 0o755 });
    }
  }
  const script = `
    const { readdirSync } = await import("node:fs");
    const { withGitleaks } = await import(${JSON.stringify(shared)});
    const loaded = readdirSync(${JSON.stringify(marks)});
    const skip = withGitleaks.skip;
    console.log(JSON.stringify({ loaded, skip, read: readdirSync(${JSON.stringify(marks)}) }));
  `;
  // On Windows the variable may be named Path: the one that the process has is the one that is changed.
  const pathName = Object.keys(process.env).find((name) => name.toUpperCase() === "PATH") ?? "PATH";
  const env = { ...process.env, [pathName]: `${programs}${delimiter}${process.env[pathName] ?? ""}` };
  const run = spawnSync(process.execPath, ["--input-type=module", "--eval", script], { encoding: "utf8", env });
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(JSON.parse(run.stdout), { loaded: [], skip: false, read: ["gitleaks"] });
});

test("a folder refuses a new file while the test asks it to, and takes one again", { skip: noRefusal }, () => {
  const folder = temporaryFolder();
  const write = (name: string): void => writeFileSync(join(folder, name), "");
  refusingNewFiles(folder, () => assert.throws(() => write("refused"), /EACCES|EPERM/));
  write("taken");
  assert.deepEqual(readdirSync(folder), ["taken"]);
});

test(
  "a program that lets a file go by itself may have ended before the test does",
  { skip: process.platform !== "win32" && "only Windows keeps a file from being moved while it is open" },
  async () => {
    const file = join(temporaryFolder(), "a.txt");
    writeFileSync(file, "one");
    await holding(file, () => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1500), 1);
  },
);
