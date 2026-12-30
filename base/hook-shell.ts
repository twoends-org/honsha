// The PreToolUse hook of the session's shell tools: it refuses a line that would do what is the person's alone, or skip
// a git hook. Each module that is on judges the commands of one program; an error of the hook stops no command.
import { hostRefusal } from "./host.ts";
import { endHook, guardedRoot, isInGit, readInput, unreadRefusal } from "./hook.ts";
import type { Module, ShellGuard } from "./module.ts";
import { guardedHost, guardedProject } from "./project.ts";
import { allModules, modulesOn } from "./registry.ts";
import { commandsIn, runs } from "./shell-line.ts";

interface HookInput {
  cwd?: unknown;
  tool_name?: unknown;
  tool_input?: { command?: unknown } | null;
}

interface Judge extends ShellGuard {
  isOn(root: string): boolean;
}

const followsIn = (root: string): string | null =>
  modulesOn(guardedProject(root)).find(({ follows }) => follows !== undefined)?.follows ?? null;

function judgesOf({ name, guards, host }: Module): Judge[] {
  const judges: Judge[] = [];
  if (guards?.shell !== undefined)
    judges.push({
      ...guards.shell,
      isOn: (root) => modulesOn(guardedProject(root)).some((each) => each.name === name),
    });
  const program = host?.program;
  if (program !== undefined)
    judges.push({
      program: program.name,
      refused: ({ root, commands }) => hostRefusal(program, commands, () => followsIn(root)),
      isOn: (root) => guardedHost(root, name),
    });
  return judges;
}

const inBash = (programs: string[]): string =>
  `The guard reads the lines of Bash alone, and this one is of PowerShell and names ${programs.join(" and ")}: ` +
  "run it with the tool Bash.";

function refusal(): string | null {
  const read = readInput();
  if (read === null) return unreadRefusal("read this command");
  const input = read as HookInput;
  const line = input.tool_input?.command;
  if (typeof line !== "string") return null;
  const commands = input.tool_name === "PowerShell" ? null : commandsIn(line);
  // Where the commands cannot be told, a program counts as run where the text names it. Most lines run none that is
  // judged: for them no project is looked for.
  const run = allModules()
    .flatMap(judgesOf)
    .filter(({ program }) =>
      Array.isArray(commands)
        ? commands.some(({ words }) => runs(words, program))
        : new RegExp(`\\b${program}\\b`, "i").test(line),
    );
  if (run.length === 0) return null;
  const folder = typeof input.cwd === "string" && input.cwd !== "" ? input.cwd : process.cwd();
  const root = guardedRoot(folder);
  if (root === null || !isInGit(root)) return null;
  const judges = run.filter(({ isOn }) => isOn(root));
  if (judges.length === 0) return null;
  if (commands === null) return inBash(judges.map(({ program }) => program));
  if (typeof commands === "string") return commands;
  for (const judge of judges) {
    const refused = judge.refused({ root, folder, line, commands });
    if (refused !== null) return refused;
  }
  return null;
}

endHook("the shell hook failed, and the command goes on", refusal);
