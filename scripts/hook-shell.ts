// The PreToolUse hook of the session's shell tools. It ends with code 2, and the reason on stderr, to refuse a line
// that would do what is the person's alone, or write their word in their place: the platform then gives the reason to
// the session. Outside a project that has joined it lets everything through, and so does an error of its own, which
// ends it with code 1 and is shown without stopping the command.

import { readFileSync } from "node:fs";
import { shellRefusal, wordRefusal } from "./lib/gate.ts";
import { git } from "./lib/git.ts";
import { endHook } from "./lib/hook.ts";
import { findProjectRoot } from "./lib/paths.ts";
import { defaultBranchOf, isBranchName } from "./lib/profile.ts";

interface HookInput {
  cwd?: unknown;
  tool_name?: unknown;
  tool_input?: { command?: unknown } | null;
}

function refusal(): string | null {
  const input = JSON.parse(readFileSync(0, "utf8")) as HookInput;
  const line = input.tool_input?.command;
  if (typeof line !== "string") return null;
  // Most lines concern neither the person's word nor git: for them no project is looked for.
  const powershell = input.tool_name === "PowerShell";
  const word = wordRefusal(line, powershell);
  if (word === null && !/\b(git|gh)\b/i.test(line)) return null;
  const root = findProjectRoot(typeof input.cwd === "string" && input.cwd !== "" ? input.cwd : process.cwd());
  if (root === null || git(root, "rev-parse", "--git-dir") === null) return null;
  if (word !== null) return word;
  // The guard stands on the profile's default branch and on the one that each remote names as its own, where git
  // knows it: a profile that names another branch does not move the guard off the one that the person merges into.
  const ofRemotes = git(root, "for-each-ref", "--format=%(symref:lstrip=3)", "refs/remotes/*/HEAD") ?? "";
  const guarded = new Set([defaultBranchOf(root), ...ofRemotes.split(/\r?\n/).filter(isBranchName)]);
  const branch = git(root, "branch", "--show-current") ?? "";
  for (const defaultBranch of guarded) {
    const refused = shellRefusal({ line, branch, defaultBranch, powershell });
    if (refused !== null) return refused;
  }
  return null;
}

endHook("the shell hook failed, and the command goes on", refusal);
