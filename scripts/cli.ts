// The one entry point of the plugin's commands: `honsha <command>`, which `bin/honsha` starts.

import { init } from "./commands/init.ts";

interface Command {
  usage: string;
  summary: string;
  run(args: string[]): void;
}

const MINIMUM_NODE = 26;

const COMMANDS = new Map<string, Command>([
  [
    "init",
    {
      usage: "init [folder]",
      summary: "Make a repository join: its profile, its documents, the pre-push guard. Safe to run again.",
      run(args) {
        if (args.length > 1) throw new Error("init takes one folder at most");
        init(args[0] ?? process.cwd(), (line) => console.log(line));
      },
    },
  ],
]);

function usage(): string {
  const commands = [...COMMANDS.values()].map((command) => `  honsha ${command.usage}\n      ${command.summary}`);
  return ["Usage:", ...commands].join("\n");
}

function main(args: string[]): number {
  if (Number(process.versions.node.split(".")[0]) < MINIMUM_NODE) {
    console.error(`honsha: Node.js ${MINIMUM_NODE} or later is needed, and this is ${process.versions.node}.`);
    return 1;
  }
  const [name, ...rest] = args;
  if (name === undefined || name === "help" || name === "--help") {
    console.log(usage());
    return 0;
  }
  const command = COMMANDS.get(name);
  if (command === undefined) {
    console.error(`honsha: "${name}" is not a command.\n${usage()}`);
    return 1;
  }
  try {
    command.run(rest);
    return 0;
  } catch (error) {
    console.error(`honsha: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

process.exitCode = main(process.argv.slice(2));
