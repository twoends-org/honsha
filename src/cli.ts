// `honsha <command> [arguments]`. Each command is src/commands/<command>.ts (see src/lib/command.ts), so adding
// a command never edits a shared file.
import { spawnSync } from "node:child_process";
import { closeSync, existsSync, readdirSync, writeSync } from "node:fs";
import { enableCompileCache } from "node:module";
import { fileURLToPath } from "node:url";
import { isCommand, type Command } from "./lib/command.ts";
import { CliError, EXIT } from "./lib/errors.ts";
import { visibleLine } from "./lib/invisible.ts";
import { HANDED_OVER, handedOver, installedCli } from "./lib/kit.ts";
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

/**
 * An error the kit did not expect, as stderr shows it: its stack, whose message may quote outside text, each line a
 * visible one (lib/invisible.ts).
 */
export function internalError(error: unknown): string {
  const text = error instanceof Error ? (error.stack ?? error.message) : String(error);
  return `honsha: internal error\n${text.split(/\r?\n/).map(visibleLine).join("\n")}\n`;
}

export async function main(argv: string[]): Promise<number> {
  const [name, ...args] = argv;
  const asked = name === "help" || name === "--help" || name === "-h";
  const command = name === undefined || asked ? undefined : await load(name);
  const usage = name === undefined || asked ? await help() : "";
  // Everything the command needs is loaded: the older copy that handed it over leaves it to this one (lib/kit.ts).
  // The pipe is closed at once, so that no program the command starts holds it open and keeps that copy waiting.
  if (handedOver) writeSync(3, "started\n");
  if (handedOver) closeSync(3);
  if (command) return await command.run(args);
  if (asked) {
    process.stdout.write(usage);
    return EXIT.ok;
  }
  process.stderr.write(name === undefined ? usage : `honsha: unknown command "${name}". Run "honsha help".\n`);
  return EXIT.usage;
}

if (import.meta.main) {
  // `rules` runs before every shell command and edit: Node's on-disk cache of compiled modules (in the system's
  // temporary folder) spares the command's modules, loaded from here on, their compilation.
  enableCompileCache();
  try {
    // A session keeps the plugin copy it loaded: after an update, that copy hands each command to the installed one.
    // When the installed copy fails before its command starts (it cannot start, or a module is missing from a folder
    // half-written by an update), it never writes to the pipe on its file descriptor 3, and this copy runs the
    // command itself, as when the installed CLI is missing: no hook goes unchecked for a broken hand-over.
    // No timeout of its own: the child is the command itself, which bounds the programs it starts, and Claude Code
    // bounds a hook. On Windows, ending a hook at its timeout leaves this child running; `rules` and `context` are
    // short.
    const installed = installedCli(KIT_ROOT, claudeDir());
    const child =
      installed === undefined
        ? undefined
        : spawnSync(process.execPath, [installed, ...process.argv.slice(2)], {
            stdio: ["inherit", "inherit", "inherit", "pipe"],
            env: { ...process.env, [HANDED_OVER]: KIT_ROOT },
            windowsHide: true,
          });
    if (child?.error) process.stderr.write(`honsha: the hand-over failed: ${child.error.message}\n`);
    process.exitCode =
      (child?.output?.[3]?.length ?? 0) > 0 ? (child?.status ?? EXIT.internal) : await main(process.argv.slice(2));
  } catch (error) {
    if (error instanceof CliError) {
      process.stderr.write(`honsha: ${error.message}\n`);
      process.exitCode = error.code;
    } else {
      process.stderr.write(internalError(error));
      process.exitCode = EXIT.internal;
    }
  }
}
