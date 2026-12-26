// What the tests of the hook of an edit share: how the hook is started, and a project that it guards.

import { join } from "node:path";
import { PLUGIN_ROOT } from "./paths.ts";
import { spawnSync } from "./programs.ts";
import { commitFile, temporaryRepository } from "./testing.ts";

/** Starts the hook as the platform does before an edit: the tool's input on stdin, the verdict as the exit code. */
export function edit(folder: string, toolInput: object): { status: number | null; errors: string } {
  const result = spawnSync(process.execPath, [join(PLUGIN_ROOT, "base", "hook-edit.ts")], {
    input: JSON.stringify({ cwd: folder, tool_name: "Edit", tool_input: toolInput }),
    encoding: "utf8",
  });
  return { status: result.status, errors: result.stderr };
}

export function project(): string {
  const repository = temporaryRepository();
  commitFile(repository, "honsha.json", "{}\n");
  return repository;
}
