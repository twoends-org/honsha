// The one entry point of the plugin's commands: `honsha <command>`, which `bin/honsha` starts.

import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { init } from "./commands/init.ts";
import { review, reviewRecord } from "./commands/review.ts";
import { verify } from "./commands/verify.ts";
import { workCheck, workClose, workNew, workReopen } from "./commands/work.ts";

interface Command {
  usage: string;
  summary: string;
  run(args: string[]): void;
}

const MINIMUM_NODE = 26;

const log = (line: string): void => console.log(line);
const here = (): string => process.cwd();

function today(): string {
  const now = new Date();
  const two = (part: number): string => String(part).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

/** What was piped to the command, which has to be something. */
function piped(what: string): string {
  const text = process.stdin.isTTY ? "" : readFileSync(0, "utf8");
  if (text.trim() === "") throw new Error(`${what} is expected on stdin, and nothing was piped in`);
  return text;
}

function nothingMore(name: string, args: string[]): void {
  if (args.length > 0) throw new Error(`\`honsha ${name}\` takes nothing after it: "${args.join(" ")}"`);
}

const COMMANDS = new Map<string, Command>([
  [
    "init",
    {
      usage: "init [folder]",
      summary: "Make a repository join: its profile, its documents, the pre-push guard. Safe to run again.",
      run(args) {
        if (args.length > 1) throw new Error("init takes one folder at most");
        init(args[0] ?? here(), log);
      },
    },
  ],
  [
    "work new",
    {
      usage: 'work new <slug> --lane quick|standard|planned [--title "<title>"]',
      summary: "Open a work from the default branch: its file under docs/work/ and its branch.",
      run(args) {
        const { values, positionals } = parseArgs({
          args,
          options: { lane: { type: "string" }, title: { type: "string" } },
          allowPositionals: true,
        });
        if (positionals.length !== 1) throw new Error("work new takes one slug, such as add-login");
        if (values.lane === undefined) throw new Error("work new needs --lane quick, standard or planned");
        workNew(here(), { slug: positionals[0], lane: values.lane, title: values.title, today: today() }, log);
      },
    },
  ],
  [
    "work check",
    {
      usage: "work check",
      summary: "Say what the current work lacks before it can be closed. It changes nothing.",
      run(args) {
        nothingMore("work check", args);
        workCheck(here(), log);
      },
    },
  ],
  [
    "work close",
    {
      usage: 'work close [--accept "<the person\'s words>"]',
      summary: "On the person's yes: check the work, record its review and verification, commit that and push the branch.",
      run(args) {
        const { values } = parseArgs({ args, options: { accept: { type: "string" } } });
        workClose(here(), { today: today(), accepted: values.accept }, log);
      },
    },
  ],
  [
    "work reopen",
    {
      usage: "work reopen",
      summary: "Open a closed work again, for what the person asks of it before they merge.",
      run(args) {
        nothingMore("work reopen", args);
        workReopen(here(), log);
      },
    },
  ],
  [
    "review record",
    {
      usage: "review record reviewer|security-reviewer   (the reviewer's answer on stdin)",
      summary: "Record a reviewer's answer, whole and unchanged, and say what comes next.",
      run(args) {
        if (args.length !== 1) throw new Error("review record takes the reviewer's name, and its answer on stdin");
        reviewRecord(here(), args[0], piped("the reviewer's answer"), log);
      },
    },
  ],
  [
    "review",
    {
      usage: "review [--security] [--answers] [--extra]",
      summary:
        "Build the pack of the current work's change and name the reviewers to run. --security: the change is sensitive " +
        "though no path shows it. --answers: your answers to the last reports, on stdin. --extra: the person allowed one more round.",
      run(args) {
        const { values } = parseArgs({
          args,
          options: { security: { type: "boolean" }, answers: { type: "boolean" }, extra: { type: "boolean" } },
        });
        const answers = values.answers ? piped("your answers") : null;
        review(here(), { security: values.security ?? false, extra: values.extra ?? false, answers }, log);
      },
    },
  ],
  [
    "verify",
    {
      usage: "verify",
      summary: "Run the commands of the profile's `verify`. A command that passes prints one line.",
      run(args) {
        nothingMore("verify", args);
        verify(here(), log);
      },
    },
  ],
]);

function usage(): string {
  const commands = [...COMMANDS.values()].map((command) => `  honsha ${command.usage}\n      ${command.summary}`);
  return ["Usage:", ...commands].join("\n");
}

/** A command's name is its first word, or its first two: `work new`. */
function find(args: string[]): { name: string; command: Command; rest: string[] } | null {
  for (const words of [2, 1]) {
    const name = args.slice(0, words).join(" ");
    const command = COMMANDS.get(name);
    if (command !== undefined && args.length >= words) return { name, command, rest: args.slice(words) };
  }
  return null;
}

function main(args: string[]): number {
  if (Number(process.versions.node.split(".")[0]) < MINIMUM_NODE) {
    console.error(`honsha: Node.js ${MINIMUM_NODE} or later is needed, and this is ${process.versions.node}.`);
    return 1;
  }
  if (args.length === 0 || args[0] === "help" || args[0] === "--help") {
    console.log(usage());
    return 0;
  }
  const found = find(args);
  if (found === null) {
    console.error(`honsha: "${args.join(" ")}" is not a command.\n${usage()}`);
    return 1;
  }
  try {
    found.command.run(found.rest);
    return 0;
  } catch (error) {
    console.error(`honsha: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

process.exitCode = main(process.argv.slice(2));
