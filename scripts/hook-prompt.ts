// The UserPromptSubmit hook: the person wrote in the session. It records only that, for the commands that let the
// session go on by itself up to a limit, and prints nothing: what it printed would be added to the person's message.
// It never ends with code 2, which would refuse the message.

import { readFileSync } from "node:fs";
import { git } from "./lib/git.ts";
import { findProjectRoot } from "./lib/paths.ts";
import { personWrote } from "./lib/project.ts";

try {
  const input = JSON.parse(readFileSync(0, "utf8")) as { cwd?: unknown };
  const root = findProjectRoot(typeof input.cwd === "string" && input.cwd !== "" ? input.cwd : process.cwd());
  if (root !== null && git(root, "rev-parse", "--git-dir") !== null) personWrote(root);
} catch (error) {
  process.stderr.write(`honsha: the prompt hook failed: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
