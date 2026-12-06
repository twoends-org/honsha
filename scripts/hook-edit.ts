// The PreToolUse hook of the session's edit tools. It ends with code 2, and the reason on stderr, to refuse an edit:
// the platform then gives the reason to the session. Outside a project that has joined it lets everything through,
// and so does an error of its own, which ends it with code 1 and is shown without stopping the edit.

import { existsSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { editRefusal } from "./lib/gate.ts";
import { git } from "./lib/git.ts";
import { findProjectRoot } from "./lib/paths.ts";
import { readProfile } from "./lib/profile.ts";

interface HookInput {
  cwd?: unknown;
  tool_input?: { file_path?: unknown; notebook_path?: unknown } | null;
}

/** The file that the tool is about to write, as an absolute path, or null where the input names none. */
function target(input: HookInput): string | null {
  const named = input.tool_input?.file_path ?? input.tool_input?.notebook_path;
  if (typeof named !== "string" || named === "") return null;
  const folder = typeof input.cwd === "string" && input.cwd !== "" ? input.cwd : process.cwd();
  return isAbsolute(named) ? named : resolve(folder, named);
}

function refusal(): string | null {
  const file = target(JSON.parse(readFileSync(0, "utf8")) as HookInput);
  if (file === null) return null;
  const root = findProjectRoot(dirname(file));
  if (root === null || git(root, "rev-parse", "--git-dir") === null) return null;
  const path = relative(root, file).replaceAll("\\", "/");
  // A file of git's own folder is no file of the project: the plugin's commands keep their state there.
  if (path === ".git" || path.startsWith(".git/")) return null;
  return editRefusal({
    path,
    hasCommit: git(root, "rev-parse", "--verify", "--quiet", "HEAD") !== null,
    branch: git(root, "branch", "--show-current") ?? "",
    defaultBranch: readProfile(root).defaultBranch,
    read: (wanted) => (existsSync(join(root, wanted)) ? readFileSync(join(root, wanted), "utf8") : null),
  });
}

try {
  const reason = refusal();
  if (reason !== null) {
    process.stderr.write(`honsha: ${reason}\n`);
    process.exitCode = 2;
  }
} catch (error) {
  process.stderr.write(
    `honsha: the edit hook failed, and the edit goes on: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
}
