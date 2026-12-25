// The PreToolUse hook of the session's shell tools. It ends with code 2, and the reason on stderr, to refuse a line
// that would do what is the person's alone: the platform then gives the reason to the
// session. In a project that has joined, and in a worktree without a profile of the project's repository, which
// shares its branches and git's own folder, an input that it cannot read is refused too, since it cannot read the
// line. Elsewhere it lets everything through, and so does an error of its own, which ends it with code 1 and is shown
// without stopping the command.
import { git } from "./git.ts";
import { hosts } from "./host.ts";
import { endHook, guardedRoot, readInput, unreadRefusal } from "./hook.ts";
import { guardedProject } from "./project.ts";
import { modulesOn } from "./registry.ts";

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
  // Most lines concern neither git nor what is the person's alone: for them no project is looked for.
  const powershell = input.tool_name === "PowerShell";
  const programs = ["git", ...hosts().flatMap(({ program }) => program ?? []), "honsha", "start\\.mjs"];
  if (!new RegExp(`\\b(?:${programs.join("|")})\\b`, "i").test(line)) return null;
  const folder = typeof input.cwd === "string" && input.cwd !== "" ? input.cwd : process.cwd();
  const root = guardedRoot(folder);
  if (root === null || git(root, "rev-parse", "--git-dir") === null) return null;
  for (const { guards } of modulesOn(guardedProject(root))) {
    const refused = guards?.shell?.(root, line, folder, powershell) ?? null;
    if (refused !== null) return refused;
  }
  return null;
}

endHook("the shell hook failed, and the command goes on", refusal);
