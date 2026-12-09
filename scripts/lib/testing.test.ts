import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import { PLUGIN_ROOT } from "./paths.ts";

test("a file of tests leaves no temporary folder behind, the tests' home and a repository among them", () => {
  const shared = pathToFileURL(join(PLUGIN_ROOT, "scripts", "lib", "testing.ts")).href;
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
