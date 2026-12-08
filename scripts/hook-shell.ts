// The PreToolUse hook of the session's shell tools. It ends with code 2, and the reason on stderr, to refuse a line
// that would do what is the person's alone, or write their word in their place: the platform then gives the reason to
// the session. Outside a project that has joined it lets everything through, and so does an error of its own, which
// ends it with code 1 and is shown without stopping the command.

import { readFileSync } from "node:fs";
import { shellRefusal, wordRefusal } from "./lib/gate.ts";
import { git } from "./lib/git.ts";
import { endHook } from "./lib/hook.ts";
import { findProjectRoot } from "./lib/paths.ts";
import { defaultBranchOf } from "./lib/profile.ts";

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
  return (
    word ??
    shellRefusal({
      line,
      branch: git(root, "branch", "--show-current") ?? "",
      defaultBranch: defaultBranchOf(root),
      powershell,
    })
  );
}

endHook("the shell hook failed, and the command goes on", refusal);
