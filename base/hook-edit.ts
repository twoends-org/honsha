// The PreToolUse hook of the session's edit tools. It ends with code 2, and the reason on stderr, to refuse an edit:
// the platform then gives the reason to the session. In a project that has joined, and in a worktree without a profile
// of its repository, an input that it cannot read is refused too, since it cannot judge the edit. Elsewhere it lets
// everything through, and so does an error of its own, which ends it with code 1 and is shown without stopping the
// edit.
import { dirname, relative, resolve } from "node:path";
import { git } from "./git.ts";
import { endHook, readInput, unreadRefusal } from "./hook.ts";
import { findProjectRoot, onAnotherHost, PROFILE_FILE } from "./paths.ts";
import { guardedProject, isUnreadable } from "./project.ts";
import { modulesOn } from "./registry.ts";
import { slashes } from "./text.ts";

interface HookInput {
  cwd?: unknown;
  tool_input?: { file_path?: unknown; notebook_path?: unknown } | null;
}

/**
 * The file that the tool is about to write, as an absolute path with no `.` or `..` left in it, or null where the
 * input names none, or one on another host, which is no file of the project and is not asked for.
 */
function target(input: HookInput): string | null {
  const named = input.tool_input?.file_path ?? input.tool_input?.notebook_path;
  if (typeof named !== "string" || named === "") return null;
  const folder = typeof input.cwd === "string" && input.cwd !== "" ? input.cwd : process.cwd();
  return onAnotherHost(named, folder) ? null : resolve(folder, named);
}

function refusal(): string | null {
  const input = readInput();
  if (input === null) return unreadRefusal("judge this edit");
  const file = target(input as HookInput);
  if (file === null) return null;
  // A file under a folder `.git` is judged from the folder that holds the first one, as that folder's other files are:
  // a `.git` that a line made inside git's own folder would otherwise end the climb there, and open that folder.
  const inGit = /^(.*?[\\/])\.git(?:[\\/]|$)/i.exec(file);
  const root = findProjectRoot(inGit?.[1] ?? dirname(file));
  if (root === null || git(root, "rev-parse", "--git-dir") === null) return null;
  const path = slashes(relative(root, file));
  // Git's own folder holds what the plugin's commands keep, the reviewers' verdicts among it, and git's hooks. Where
  // the names of files have no case it is the same folder under any.
  if (/^\.git(\/|$)/i.test(path)) {
    return "Git's own folder is never yours to edit: the commands of `honsha` and of git write there, and what they keep is read as theirs.";
  }
  if (path === PROFILE_FILE && isUnreadable(root)) return null;
  for (const { guards } of modulesOn(guardedProject(root))) {
    const refused = guards?.edit?.(root, path) ?? null;
    if (refused !== null) return refused;
  }
  return null;
}

endHook("the edit hook failed, and the edit goes on", refusal);
