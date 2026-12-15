// The PreToolUse hook of the session's edit tools. It ends with code 2, and the reason on stderr, to refuse an edit:
// the platform then gives the reason to the session. In a project that has joined, and in a worktree without a profile
// of its repository, an input that it cannot read is refused too, since it cannot judge the edit. Elsewhere it lets
// everything through, and so does an error of its own, which ends it with code 1 and is shown without stopping the
// edit.

import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { editRefusal } from "./lib/gate.ts";
import { git } from "./lib/git.ts";
import { endHook, readInput, unreadRefusal } from "./lib/hook.ts";
import { findProjectRoot } from "./lib/paths.ts";
import { defaultBranchOf } from "./lib/profile.ts";

interface HookInput {
  cwd?: unknown;
  tool_input?: { file_path?: unknown; notebook_path?: unknown } | null;
}

/**
 * The file that the tool is about to write, as an absolute path with no `.` or `..` left in it, or null where the
 * input names none.
 */
function target(input: HookInput): string | null {
  const named = input.tool_input?.file_path ?? input.tool_input?.notebook_path;
  if (typeof named !== "string" || named === "") return null;
  const folder = typeof input.cwd === "string" && input.cwd !== "" ? input.cwd : process.cwd();
  return resolve(folder, named);
}

function refusal(): string | null {
  const input = readInput();
  if (input === null) return unreadRefusal("say whether this edit is inside a piece of work");
  const file = target(input as HookInput);
  if (file === null) return null;
  // A file under a folder `.git` is judged from the folder that holds the first one, as that folder's other files are:
  // a `.git` that a line made inside git's own folder would otherwise end the climb there, and open that folder.
  const inGit = /^(.*?[\\/])\.git(?:[\\/]|$)/i.exec(file);
  const root = findProjectRoot(inGit?.[1] ?? dirname(file));
  if (root === null || git(root, "rev-parse", "--git-dir") === null) return null;
  const path = relative(root, file).replaceAll("\\", "/");
  // Git's own folder holds what the plugin's commands keep, the reviewers' verdicts among it, and git's hooks. Where
  // the names of files have no case it is the same folder under any.
  if (/^\.git(\/|$)/i.test(path)) {
    return "Git's own folder is never yours to edit: the commands of `honsha` and of git write there, and what they keep is read as theirs.";
  }
  return editRefusal({
    path,
    hasCommit: git(root, "rev-parse", "--verify", "--quiet", "HEAD") !== null,
    branch: git(root, "branch", "--show-current") ?? "",
    defaultBranch: defaultBranchOf(root),
    read: (wanted) => (existsSync(join(root, wanted)) ? readFileSync(join(root, wanted), "utf8") : null),
  });
}

endHook("the edit hook failed, and the edit goes on", refusal);
