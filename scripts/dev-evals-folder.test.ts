import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { basename, dirname } from "node:path";
import { test } from "node:test";
import { childEnvironment, runFolder } from "./dev-evals-folder.ts";
import { temporaryFolder } from "./lib/testing.ts";

test("a run's folder is made new and empty, in the folder that it is given", () => {
  const parent = temporaryFolder();
  const folder = runFolder(parent);
  assert.equal(dirname(folder), parent);
  assert.match(basename(folder), /^honsha-evals-./);
  assert.ok(existsSync(folder));
  assert.deepEqual(readdirSync(folder), []);
});

test("two runs are given two folders", () => {
  const parent = temporaryFolder();
  const first = runFolder(parent);
  const second = runFolder(parent);
  assert.notEqual(first, second);
  assert.deepEqual(readdirSync(parent).toSorted(), [basename(first), basename(second)].toSorted());
});

test("the child's environment names the run's folder as its temporary folder, in each of the three variables", () => {
  const environment = childEnvironment({ TMPDIR: "/tmp", TEMP: "C:\\Temp", TMP: "C:\\Temp" }, "the run's folder");
  assert.deepEqual(environment, { TMPDIR: "the run's folder", TEMP: "the run's folder", TMP: "the run's folder" });
});

test("a variable of one of those names in another case, which Windows reads as the same, is replaced", () => {
  const environment = childEnvironment({ temp: "C:\\Temp", Tmp: "C:\\Temp", TmpDir: "/tmp" }, "the run's folder");
  assert.deepEqual(environment, { TMPDIR: "the run's folder", TEMP: "the run's folder", TMP: "the run's folder" });
});

test("the rest of the environment is kept, and the environment given is left as it was", () => {
  const given = { Path: "C:\\Git\\usr\\bin", HOME: "/home/someone", TEMP: "C:\\Temp", TEMPLATE: "kept" };
  const environment = childEnvironment(given, "the run's folder");
  assert.deepEqual(environment, {
    Path: "C:\\Git\\usr\\bin",
    HOME: "/home/someone",
    TEMPLATE: "kept",
    TMPDIR: "the run's folder",
    TEMP: "the run's folder",
    TMP: "the run's folder",
  });
  assert.deepEqual(given, { Path: "C:\\Git\\usr\\bin", HOME: "/home/someone", TEMP: "C:\\Temp", TEMPLATE: "kept" });
});
