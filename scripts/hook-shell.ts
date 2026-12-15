// The PreToolUse hook of the session's shell tools. It ends with code 2, and the reason on stderr, to refuse a line
// that would do what is the person's alone, or write their word in their place: the platform then gives the reason to
// the session. In a project that has joined, and in a worktree without a profile of the project's repository, which
// shares its branches and git's own folder, an input that it cannot read is refused too, since it cannot read the
// line. Elsewhere it lets everything through, and so does an error of its own, which ends it with code 1 and is shown
// without stopping the command.

import { shellRefusal, wordRefusal } from "./lib/gate.ts";
import { git } from "./lib/git.ts";
import { endHook, guardedRoot, readInput, unreadRefusal } from "./lib/hook.ts";
import { defaultBranchOf, isBranchName } from "./lib/profile.ts";

interface HookInput {
  cwd?: unknown;
  tool_name?: unknown;
  tool_input?: { command?: unknown } | null;
}

function refusal(): string | null {
  const read = readInput();
  if (read === null) return unreadRefusal("read this command");
  const input = read as HookInput;
  const line = input.tool_input?.command;
  if (typeof line !== "string") return null;
  // Most lines concern neither the person's word nor git: for them no project is looked for.
  const powershell = input.tool_name === "PowerShell";
  const word = wordRefusal(line, powershell);
  if (word === null && !/\b(git|gh)\b/i.test(line)) return null;
  const folder = typeof input.cwd === "string" && input.cwd !== "" ? input.cwd : process.cwd();
  const root = guardedRoot(folder);
  if (root === null || git(root, "rev-parse", "--git-dir") === null) return null;
  if (word !== null) return word;
  // The guard stands on the profile's default branch and on the one that each remote names as its own, where git
  // knows it: a profile that names another branch does not move the guard off the one that the person merges into.
  const ofRemotes = git(root, "for-each-ref", "--format=%(symref:lstrip=3)", "refs/remotes/*/HEAD") ?? "";
  const guarded = new Set([defaultBranchOf(root), ...ofRemotes.split(/\r?\n/).filter(isBranchName)]);
  // The line runs in the session's folder, on the branch of the worktree there, which may be another than the root's.
  // Git starts in the root, which is there, and is sent to the folder: one that is gone gives no branch, not an error.
  const branch = git(root, "-C", folder, "branch", "--show-current") ?? "";
  for (const defaultBranch of guarded) {
    const refused = shellRefusal({ line, branch, defaultBranch, powershell });
    if (refused !== null) return refused;
  }
  return null;
}

endHook("the shell hook failed, and the command goes on", refusal);
