// The one entry point of the plugin's commands: `honsha <command>`, which `bin/honsha` starts.

import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { doctor } from "./commands/doctor.ts";
import { init } from "./commands/init.ts";
import { lessonAdd, lessonFind } from "./commands/lesson.ts";
import { review, reviewRecord } from "./commands/review.ts";
import { securityAssess, securityRecord, securityScan } from "./commands/security.ts";
import { topics } from "./commands/topics.ts";
import { verify } from "./commands/verify.ts";
import { workCheck, workClose, workNew, workReopen } from "./commands/work.ts";
import { dayOf } from "./lib/assessment.ts";

interface Command {
  usage: string;
  summary: string;
  run(args: string[]): void;
}

const MINIMUM_NODE = 26;

const log = (line: string): void => console.log(line);
const here = (): string => process.cwd();

const today = (): string => dayOf(new Date());

/** What was piped to the command, which has to be something. */
function piped(what: string): string {
  const text = process.stdin.isTTY ? "" : readFileSync(0, "utf8");
  if (text.trim() === "") throw new Error(`${what} is expected on stdin, and nothing was piped in`);
  return text;
}

/** The commands that check a work take no option: each has one way to run, and none that asks less of the work. */
function nothingMore(name: string, args: string[]): void {
  if (args.length > 0)
    throw new Error(`\`honsha ${name}\` takes nothing after it, and has no option: "${args.join(" ")}"`);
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
        const [slug, ...more] = positionals;
        if (slug === undefined || more.length > 0) throw new Error("work new takes one slug, such as add-login");
        if (values.lane === undefined) throw new Error("work new needs --lane quick, standard or planned");
        workNew(here(), { slug, lane: values.lane, title: values.title, today: today() }, log);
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
      usage: "work close",
      summary:
        "On the person's yes: check the work, record its review and verification, commit that and push the branch.",
      run(args) {
        nothingMore("work close", args);
        workClose(here(), today(), log);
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
        const [reviewer, ...more] = args;
        if (reviewer === undefined || more.length > 0)
          throw new Error("review record takes the reviewer's name, and its answer on stdin");
        reviewRecord(here(), reviewer, piped("the reviewer's answer"), log);
      },
    },
  ],
  [
    "review",
    {
      usage: "review",
      summary: "Run the project's checks, build the pack of the current work's change and name the reviewers to start.",
      run(args) {
        nothingMore("review", args);
        review(here(), log);
      },
    },
  ],
  [
    "lesson add",
    {
      usage: "lesson add project|machine <topic>   (on stdin, one line each: Symptom: … / Cause: … / Do: …)",
      summary:
        "Write a lesson down: the project's, committed with the current work, or this machine's, for what is true of its tools.",
      run(args) {
        const [store, topic, ...more] = args;
        if (store === undefined || topic === undefined || more.length > 0) {
          throw new Error("lesson add takes the store, project or machine, and one topic, such as build");
        }
        lessonAdd(here(), store, topic, piped("the lesson"), today(), log);
      },
    },
  ],
  [
    "lesson find",
    {
      usage: "lesson find [word…]",
      summary:
        "Print the lessons, the project's and the machine's, that hold every word. With no word, name the topics.",
      run(args) {
        lessonFind(here(), args, log);
      },
    },
  ],
  [
    "topics",
    {
      usage: "topics [card]",
      summary:
        "Print when to consider what, or one card of the plugin's practice: code, security, or a pack of the project.",
      run(args) {
        if (args.length > 1) throw new Error("topics takes one card at most, such as code");
        topics(here(), args[0], log);
      },
    },
  ],
  [
    "security scan",
    {
      usage: "security scan",
      summary:
        "Run the scans over the whole repository: its history for secrets, its lockfiles for vulnerable dependencies.",
      run(args) {
        nothingMore("security scan", args);
        securityScan(here(), log);
      },
    },
  ],
  [
    "security assess",
    {
      usage: "security assess",
      summary:
        "On the person's request: open the work of a security assessment, run the scans and build the assessor's pack.",
      run(args) {
        nothingMore("security assess", args);
        securityAssess(here(), today(), log);
      },
    },
  ],
  [
    "security record",
    {
      usage: "security record   (the assessor's answer on stdin)",
      summary: "Write the project's security report from the assessor's answer, whole and unchanged.",
      run(args) {
        nothingMore("security record", args);
        securityRecord(here(), piped("the assessor's answer"), today(), log);
      },
    },
  ],
  [
    "doctor",
    {
      usage: "doctor",
      summary:
        "Say which tools the plugin finds on this machine and what this project lacks, with how to install what is missing.",
      run(args) {
        nothingMore("doctor", args);
        doctor(here(), log);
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
