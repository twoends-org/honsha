import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { PLUGIN_ROOT } from "./lib/paths.ts";
import { commitFile, isolateGit, mustGit, temporaryFolder, temporaryRepository } from "./lib/testing.ts";

isolateGit();

/** Starts the hook as the platform does before an edit: the tool's input on stdin, the verdict as the exit code. */
function edit(folder: string, toolInput: object): { status: number | null; errors: string } {
  const result = spawnSync(process.execPath, [join(PLUGIN_ROOT, "scripts", "hook-edit.ts")], {
    input: JSON.stringify({ cwd: folder, tool_name: "Edit", tool_input: toolInput }),
    encoding: "utf8",
  });
  return { status: result.status, errors: result.stderr };
}

function project(): string {
  const repository = temporaryRepository();
  commitFile(repository, "honsha.json", "{}\n");
  return repository;
}

/** Writes the file of the work 0001-add-login with this plan, on the work's branch. */
function writeWork(repository: string, plan: string): void {
  if (mustGit(repository, "branch", "--show-current") === "main")
    mustGit(repository, "switch", "--create", "work/0001-add-login");
  mkdirSync(join(repository, "docs", "work"), { recursive: true });
  writeFileSync(
    join(repository, "docs", "work", "0001-add-login.md"),
    `# 0001 Add login\n\n- Lane: standard\n- Status: open\n\n## Plan\n\n${plan}\n`,
  );
}

test("outside a project that has joined an edit goes on", () => {
  const folder = temporaryRepository();
  assert.deepEqual(edit(folder, { file_path: join(folder, "a.txt") }), { status: 0, errors: "" });
  assert.equal(edit(temporaryFolder(), { file_path: "a.txt" }).status, 0);
});

test("on the default branch an edit is refused with code 2 and the reason", () => {
  const repository = project();
  const refused = edit(repository, { file_path: join(repository, "src", "new.ts") });
  assert.equal(refused.status, 2);
  assert.match(refused.errors, /^honsha: No work is open: main is not a work's branch/);
});

test("a path from the session's folder is judged as the file that it names", () => {
  const repository = project();
  assert.equal(edit(repository, { file_path: "src/new.ts" }).status, 2);
  assert.equal(edit(repository, { notebook_path: "notes.ipynb" }).status, 2);
});

test("in a work the plan's approval opens the project, and before it the work's file alone", () => {
  const repository = project();
  writeWork(repository, "One step.\n\nApproved:");
  const refused = edit(repository, { file_path: "src/new.ts" });
  assert.equal(refused.status, 2);
  assert.match(refused.errors, /The plan of 0001-add-login is not approved yet/);
  assert.equal(edit(repository, { file_path: "docs/work/0001-add-login.md" }).status, 0);
  writeWork(repository, 'One step.\n\nApproved: "ok" (2026-12-06)');
  assert.deepEqual(edit(repository, { file_path: "src/new.ts" }), { status: 0, errors: "" });
});

test("a file outside the project is not the project's, wherever the session is", () => {
  const repository = project();
  assert.equal(edit(repository, { file_path: join(temporaryFolder(), "scratch.txt") }).status, 0);
});

test("a tool input that names no file, or a profile that is wrong, stops no edit", () => {
  const repository = project();
  assert.equal(edit(repository, {}).status, 0);
  writeFileSync(join(repository, "honsha.json"), "{");
  const failed = edit(repository, { file_path: "src/new.ts" });
  assert.equal(failed.status, 1);
  assert.match(failed.errors, /the edit hook failed, and the edit goes on/);
});
