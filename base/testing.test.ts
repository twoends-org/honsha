import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { GITLEAKS } from "../modules/security/tools.ts";
import { mustGit, tryGit } from "./git.ts";
import { PLUGIN_ROOT } from "./paths.ts";
import { spawnSync } from "./programs.ts";
import {
  commitFile,
  copyOf,
  isolateGit,
  joinedProject,
  skippedWithout,
  temporaryFolder,
  temporaryRepository,
} from "./testing.ts";
import { pathToFileURL } from "node:url";
import { test } from "node:test";

isolateGit();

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

test("the copy of a repository is another folder, on the same commit and clean, and a commit in it leaves the first as it was", () => {
  const first = temporaryRepository();
  commitFile(first, "a.txt", "a\n");
  const head = mustGit(first, "rev-parse", "HEAD");
  const copy = copyOf(first);
  assert.notEqual(copy, first);
  assert.equal(mustGit(copy, "rev-parse", "HEAD"), head);
  assert.equal(mustGit(copy, "status", "--porcelain"), "");
  commitFile(copy, "b.txt", "b\n");
  assert.equal(mustGit(first, "rev-parse", "HEAD"), head);
  assert.ok(!existsSync(join(first, "b.txt")));
  assert.equal(mustGit(first, "status", "--porcelain"), "");
});

test("a commit in a repository of the tests starts no maintenance of git's, which would go on in the background", () => {
  const repository = temporaryRepository();
  const traced = spawnSync("git", ["commit", "--allow-empty", "--message", "chore: change nothing"], {
    cwd: repository,
    encoding: "utf8",
    env: { ...process.env, GIT_TRACE: "1" },
  });
  assert.equal(traced.status, 0, traced.stderr);
  // The trace is there, and names no other git that the commit started: `maintenance`, or `gc` where git is older.
  assert.match(traced.stderr, /git commit --allow-empty/);
  assert.doesNotMatch(traced.stderr, /git (maintenance|gc)\b/);
});

test("two repositories of the tests, empty or joined, are two folders, each with its own commits and configuration", () => {
  for (const make of [temporaryRepository, joinedProject]) {
    const one = make();
    const other = make();
    assert.notEqual(one, other);
    const before = mustGit(other, "log", "--format=%H", "--all");
    commitFile(one, "a.txt", "a\n");
    mustGit(one, "config", "honsha.test", "one");
    assert.equal(mustGit(other, "log", "--format=%H", "--all"), before);
    assert.equal(tryGit(other, "config", "honsha.test").ok, false);
    assert.ok(!existsSync(join(other, "a.txt")));
  }
});

test("a tool's skip asks for its version at its first read alone, and says that it is not installed where none comes", () => {
  let asked = 0;
  const missing = skippedWithout(GITLEAKS, () => {
    asked += 1;
    return null;
  });
  assert.equal(asked, 0);
  assert.equal(missing.skip, "gitleaks is not installed");
  assert.equal(missing.skip, "gitleaks is not installed");
  assert.equal(asked, 1);
  // A tool that started and printed nothing is there.
  assert.equal(skippedWithout(GITLEAKS, () => "").skip, false);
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
