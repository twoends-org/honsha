import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { test } from "node:test";
import { PLUGIN_ROOT } from "./lib/paths.ts";
import { commitFile, isolateGit, mustGit, temporaryFolder, temporaryRepository } from "./lib/testing.ts";

isolateGit();

/** Starts the hook as the platform does before a shell command: the tool's input on stdin, the verdict as the exit code. */
function shell(folder: string, command: unknown): { status: number | null; errors: string } {
  const result = spawnSync(process.execPath, [join(PLUGIN_ROOT, "scripts", "hook-shell.ts")], {
    input: JSON.stringify({ cwd: folder, tool_name: "Bash", tool_input: { command } }),
    encoding: "utf8",
  });
  return { status: result.status, errors: result.stderr };
}

test("outside a project that has joined every command goes on", () => {
  assert.deepEqual(shell(temporaryRepository(), "gh pr merge 3"), { status: 0, errors: "" });
  assert.deepEqual(shell(temporaryFolder(), "git push --force"), { status: 0, errors: "" });
});

test("in a project a command that is the person's alone is refused with code 2 and the reason", () => {
  const repository = temporaryRepository();
  commitFile(repository, "honsha.json", '{"defaultBranch": "main"}\n');
  const merged = shell(repository, "git merge work/0001-add-login");
  assert.equal(merged.status, 2);
  assert.match(merged.errors, /^honsha: The person merges into main: you never do/);

  mustGit(repository, "switch", "--create", "work/0001-add-login");
  assert.equal(shell(join(repository), "gh pr merge 3 --squash").status, 2);
  assert.equal(shell(repository, "git push --no-verify").status, 2);
  assert.deepEqual(shell(repository, "git push --set-upstream origin work/0001-add-login"), { status: 0, errors: "" });
  assert.deepEqual(shell(repository, "pnpm test"), { status: 0, errors: "" });
  assert.deepEqual(shell(repository, undefined), { status: 0, errors: "" });
});

test("a profile that is wrong does not switch the guard off, and its default branch is still read", () => {
  const repository = temporaryRepository();
  commitFile(repository, "honsha.json", '{"defaultBranch": "main", "notAKey": 1}\n');
  assert.equal(shell(repository, "git merge work/0001-add-login").status, 2);
  assert.equal(shell(repository, "gh pr merge 3").status, 2);
  commitFile(repository, "honsha.json", "{\n");
  assert.equal(shell(repository, "git push origin main").status, 2);
});

test("an input that it cannot read lets the command go on", () => {
  const result = spawnSync(process.execPath, [join(PLUGIN_ROOT, "scripts", "hook-shell.ts")], {
    input: "not json",
    encoding: "utf8",
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /^honsha: the shell hook failed, and the command goes on/);
});
