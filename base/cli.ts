// The one entry point of the plugin's commands: `honsha <command>`, which `bin/honsha` starts. The modules give them.

import type { Command, Module } from "./module.ts";
import { findProjectRoot } from "./paths.ts";
import { projectAt } from "./project.ts";
import { allModules, modulesOffIn, offHere } from "./registry.ts";

const log = (line: string): void => console.log(line);

function usage(): string {
  const commands = allModules().flatMap((module) =>
    (module.commands ?? []).map(
      ({ name, takes, summary }) => `  honsha ${name}${takes && ` ${takes}`}\n      ${summary}`,
    ),
  );
  return ["Usage:", ...commands].join("\n");
}

/** A command's name is its first word, or its first two: `work new`. */
function find(args: string[]): { module: Module; command: Command; rest: string[] } | null {
  for (const words of [2, 1]) {
    const name = args.slice(0, words).join(" ");
    for (const module of allModules()) {
      const command = module.commands?.find((each) => each.name === name);
      if (command !== undefined && args.length >= words) return { module, command, rest: args.slice(words) };
    }
  }
  return null;
}

/** A module that a project turned off gives no command there. The one that is always on runs whatever a profile says. */
function refuseOff(module: Module, folder: string): void {
  if (module.always === true || findProjectRoot(folder) === null) return;
  if (modulesOffIn(projectAt(folder).profile).includes(module)) throw new Error(offHere(module));
}

function main(args: string[]): number {
  if (args.length === 0 || args[0] === "help" || args[0] === "--help") {
    console.log(usage());
    return 0;
  }
  const found = find(args);
  if (found === null) {
    console.error(`honsha: "${args.join(" ")}" is not a command.\n${usage()}`);
    return 1;
  }
  const { module, command, rest } = found;
  try {
    // A command that takes nothing has one way to run, and none that asks less of a change.
    if (command.takes === "" && rest.length > 0)
      throw new Error(`\`honsha ${command.name}\` takes nothing after it, and has no option: "${rest.join(" ")}"`);
    // Claude Code sets the variable in all that a session starts, and in no terminal of the person's.
    if (command.persons === true && (process.env["CLAUDECODE"] ?? "") !== "")
      throw new Error(
        `\`honsha ${command.name}\` is the person's alone to run, in a terminal of their own, outside Claude Code: ` +
          "a session gives them its line, and waits",
      );
    refuseOff(module, process.cwd());
    command.run(rest, process.cwd(), log);
    return 0;
  } catch (error) {
    console.error(`honsha: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

process.exitCode = main(process.argv.slice(2));
