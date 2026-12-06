import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { CONTEXT_LIMIT } from "./lib/context.ts";
import { PLUGIN_ROOT } from "./lib/paths.ts";
import { isolateGit, temporaryFolder, temporaryRepository } from "./lib/testing.ts";

isolateGit();

/** Starts the hook as the platform does: its input on stdin, its context on stdout. */
function startIn(folder: string): { status: number | null; context: string; errors: string } {
  const result = spawnSync(process.execPath, [join(PLUGIN_ROOT, "scripts", "hook-start.ts")], {
    input: JSON.stringify({ cwd: folder, source: "startup" }),
    encoding: "utf8",
  });
  return { status: result.status, context: result.stdout, errors: result.stderr };
}

test("outside a project that has joined it prints nothing", () => {
  const started = startIn(temporaryRepository());
  assert.equal(started.status, 0);
  assert.equal(started.context, "");
  assert.equal(started.errors, "");
});

test("in a project that has joined it gives the context and places the guard", () => {
  const repository = temporaryRepository();
  writeFileSync(join(repository, "honsha.json"), "{}\n");
  const started = startIn(repository);
  assert.equal(started.status, 0);
  assert.match(started.context, /^# Honsha\n/);
  assert.ok(started.context.length <= CONTEXT_LIMIT);
  assert.ok(existsSync(join(repository, ".git", "hooks", "pre-push")));
});

test("from a folder inside the project it finds the project", () => {
  const repository = temporaryRepository();
  writeFileSync(join(repository, "honsha.json"), '{"defaultBranch": "trunk"}\n');
  mkdirSync(join(repository, "src", "deep"), { recursive: true });
  assert.match(startIn(join(repository, "src", "deep")).context, /never push to `trunk`/);
});

test("a profile that is wrong is said to the session, which starts all the same", () => {
  const repository = temporaryRepository();
  writeFileSync(join(repository, "honsha.json"), '{"verify": "npm test"}\n');
  const started = startIn(repository);
  assert.equal(started.status, 0);
  assert.match(started.context, /profile cannot be read/);
  assert.match(started.context, /"verify" must be a list of commands/);
});

test("a folder with a profile and no repository is said to be so", () => {
  const folder = temporaryFolder();
  writeFileSync(join(folder, "honsha.json"), "{}\n");
  assert.match(startIn(folder).context, /not a git repository/);
});
