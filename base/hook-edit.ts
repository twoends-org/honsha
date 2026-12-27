// The PreToolUse hook of the session's edit tools: it refuses an edit in git's own folder, and one that a module's
// guard does not allow. An error of its own stops no edit.
import { dirname, relative, resolve } from "node:path";
import { endHook, isInGit, readInput, unreadRefusal } from "./hook.ts";
import { judgedRoot, onAnotherHost, PROFILE_FILE } from "./paths.ts";
import { guardedProject, isUnreadable } from "./project.ts";
import { modulesOn } from "./registry.ts";
import { slashes } from "./text.ts";

interface HookInput {
  cwd?: unknown;
  tool_input?: { file_path?: unknown; notebook_path?: unknown } | null;
}

/** Null where the input names no file, or one on another host, which is none of the project's and is not asked for. */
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
  // A file is judged from the folder that holds the first `.git` on its way: one that a line made inside git's own
  // folder would otherwise end the climb there, and open that folder.
  const inGit = /^(.*?[\\/])\.git(?:[\\/]|$)/i.exec(file);
  const root = judgedRoot(inGit?.[1] ?? dirname(file));
  if (root === null || !isInGit(root)) return null;
  const path = slashes(relative(root, file));
  // Git's own folder holds its hooks and what the plugin's commands keep, the reviewers' verdicts among it. Where the
  // names of files have no case, `.GIT` is that folder too.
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
