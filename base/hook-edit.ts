// The PreToolUse hook of the session's edit tools: it refuses an edit in git's own folder, and one that a module's
// guard does not allow. An error of its own stops no edit.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { endHook, isInGit, readInput, unreadRefusal } from "./hook.ts";
import { holdsProfile, judgedRoot, onAnotherHost, PROFILE_FILE } from "./paths.ts";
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

/**
 * Git's own folder holds its hooks and what the plugin's commands keep, the reviewers' verdicts among it. Every
 * worktree shares it, so while a project joins from one it is guarded though the main folder holds no profile yet.
 */
const NOT_YOURS =
  "Git's own folder is never yours to edit: the commands of `honsha` and of git write there, and what they keep is read as theirs.";

/**
 * Git's own files say where the worktrees are, and git is not asked: it would take a folder of the project that is laid
 * out as a repository for one, and open each place that it lists, on another host too.
 */
function joinsInWorktree(main: string): boolean {
  const kept = join(main, ".git", "worktrees");
  const names = existsSync(kept) ? readdirSync(kept) : [];
  return names.some((name) => {
    const link = join(kept, name, "gitdir");
    if (!existsSync(link)) return false;
    const worktree = dirname(resolve(kept, name, readFileSync(link, "utf8").trim()));
    return !onAnotherHost(worktree, main) && holdsProfile(worktree);
  });
}

function refusal(): string | null {
  const input = readInput();
  if (input === null) return unreadRefusal("judge this edit");
  const file = target(input as HookInput);
  if (file === null) return null;
  // A file is judged from the folder that holds the first `.git` on its way: one that a line made inside git's own
  // folder would otherwise end the climb there, and open that folder.
  const holdsGit = /^(.*?[\\/])\.git(?:[\\/]|$)/i.exec(file)?.[1];
  const root = judgedRoot(holdsGit ?? dirname(file));
  if (root === null && holdsGit !== undefined && joinsInWorktree(holdsGit)) return NOT_YOURS;
  if (root === null || !isInGit(root)) return null;
  const path = slashes(relative(root, file));
  // Where the names of files have no case, `.GIT` is that folder too.
  if (/^\.git(\/|$)/i.test(path)) return NOT_YOURS;
  if (path === PROFILE_FILE && isUnreadable(root)) return null;
  for (const { guards } of modulesOn(guardedProject(root))) {
    const refused = guards?.edit?.(root, path) ?? null;
    if (refused !== null) return refused;
  }
  return null;
}

endHook("the edit hook failed, and the edit goes on", refusal);
