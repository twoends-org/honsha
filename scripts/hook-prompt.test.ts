import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { PLUGIN_ROOT } from "./lib/paths.ts";
import { countFailedAlone, failedAlone } from "./lib/project.ts";
import { commitFile, isolateGit, temporaryFolder, temporaryRepository } from "./lib/testing.ts";

isolateGit();

/** Starts the hook as the platform does when the person sends a message. */
function prompt(input: string): { status: number | null; output: string; errors: string } {
  const result = spawnSync(process.execPath, [join(PLUGIN_ROOT, "scripts", "hook-prompt.ts")], {
    input,
    encoding: "utf8",
  });
  return { status: result.status, output: result.stdout, errors: result.stderr };
}

const from = (folder: string): string => JSON.stringify({ cwd: folder, prompt: "go on" });

test("the person's message sets the failed rounds back to none, from any folder of the project, and adds nothing to it", () => {
  const repository = temporaryRepository();
  commitFile(repository, "honsha.json", "{}\n");
  mkdirSync(join(repository, "src"));
  countFailedAlone(repository);
  countFailedAlone(repository);
  assert.equal(countFailedAlone(repository), 3);

  assert.deepEqual(prompt(from(join(repository, "src"))), { status: 0, output: "", errors: "" });
  assert.equal(failedAlone(repository), 0);
  assert.deepEqual(prompt(from(repository)), { status: 0, output: "", errors: "" });
});

test("outside a project that has joined it does nothing", () => {
  assert.deepEqual(prompt(from(temporaryRepository())), { status: 0, output: "", errors: "" });
  assert.deepEqual(prompt(from(temporaryFolder())), { status: 0, output: "", errors: "" });
});

test("an input that it cannot read never refuses the person's message", () => {
  const broken = prompt("not json");
  assert.equal(broken.status, 1);
  assert.equal(broken.output, "");
  assert.match(broken.errors, /^honsha: the prompt hook failed/);
});
