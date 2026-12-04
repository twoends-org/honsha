// `honsha <command> [arguments]`. Each command is src/commands/<command>.ts (see src/lib/command.ts), so adding
// a command never edits a shared file.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { enableCompileCache } from "node:module";
import { fileURLToPath } from "node:url";
import { isCommand, type Command } from "./lib/command.ts";
import { CliError, EXIT } from "./lib/errors.ts";
import { installedCli } from "./lib/kit.ts";
import { claudeDir, KIT_ROOT } from "./lib/paths.ts";

const COMMANDS = new URL("./commands/", import.meta.url);
const NAME = /^[a-z][a-z0-9-]*$/;

async function load(name: string): Promise<Command | undefined> {
  if (!NAME.test(name)) return undefined;
  const url = new URL(`${name}.ts`, COMMANDS);
  if (!existsSync(fileURLToPath(url))) return undefined;
  const module: unknown = await import(url.href);
  if (!isCommand(module)) throw new CliError(`src/commands/${name}.ts must export summary and run`, EXIT.internal);
  return module;
}

function commandNames(): string[] {
  const dir = fileURLToPath(COMMANDS);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
    .map((file) => file.slice(0, -3))
    .filter((name) => NAME.test(name))
    .toSorted();
}

async function help(): Promise<string> {
  const lines = ["usage: honsha <command> [arguments]", "", "commands:"];
  const names = commandNames();
  const width = Math.max(4, ...names.map((name) => name.length));
  for (const name of names) {
    const command = await load(name);
    lines.push(`  ${name.padEnd(width)}  ${command?.summary ?? ""}`);
  }
  lines.push(`  ${"help".padEnd(width)}  Shows this list.`);
  return `${lines.join("\n")}\n`;
}

export async function main(argv: string[]): Promise<number> {
  const [name, ...args] = argv;
  if (name === undefined) {
    process.stderr.write(await help());
    return EXIT.usage;
  }
  if (name === "help" || name === "--help" || name === "-h") {
    process.stdout.write(await help());
    return EXIT.ok;
  }
  const command = await load(name);
  if (!command) {
    process.stderr.write(`honsha: unknown command "${name}". Run "honsha help".\n`);
    return EXIT.usage;
  }
  return await command.run(args);
}

if (import.meta.main) {
  // `rules` runs before every shell command and edit: Node's on-disk cache of compiled modules (in the system's
  // temporary folder) spares the command's modules, loaded from here on, their compilation.
  enableCompileCache();
  try {
    // A session keeps the plugin copy it loaded: after an update, that copy hands each command to the installed one.
    // No timeout of its own: the child is the command itself, which bounds the programs it starts, and Claude Code
    // bounds a hook. On Windows, ending a hook at its timeout leaves this child running; `rules` and `context` are
    // short.
    const installed = installedCli(KIT_ROOT, claudeDir());
    const handedOver =
      installed === undefined
        ? undefined
        : spawnSync(process.execPath, [installed, ...process.argv.slice(2)], { stdio: "inherit", windowsHide: true });
    if (handedOver?.error) throw handedOver.error;
    process.exitCode =
      handedOver === undefined ? await main(process.argv.slice(2)) : (handedOver.status ?? EXIT.internal);
  } catch (error) {
    if (error instanceof CliError) {
      process.stderr.write(`honsha: ${error.message}\n`);
      process.exitCode = error.code;
    } else {
      process.stderr.write(
        `honsha: internal error\n${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`,
      );
      process.exitCode = EXIT.internal;
    }
  }
}
