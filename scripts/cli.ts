// The one entry point of the plugin's commands: `honsha <command>`, which `bin/honsha` starts.

import { readFileSync } from "node:fs";
import { isatty } from "node:tty";
import { parseArgs } from "node:util";
import { assess, assessRecordKept } from "./commands/assess.ts";
import { doctor } from "./commands/doctor.ts";
import { hub, hubSet } from "./commands/hub.ts";
import { init } from "./commands/init.ts";
import { lessonAdd, lessonFind } from "./commands/lesson.ts";
import { levels, levelsSet, levelsUnset } from "./commands/levels.ts";
import { relay } from "./commands/relay.ts";
import { review, reviewRecordKept } from "./commands/review.ts";
import { topics } from "./commands/topics.ts";
import { verify } from "./commands/verify.ts";
import { workCheck, workClear, workClose, workLane, workNew, workReopen, workUpdate } from "./commands/work.ts";
import { dayOf } from "./lib/assessment.ts";
import { OWN_HOOK_CHOICES } from "./lib/git-hooks.ts";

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
  // Asked of the descriptor: `process.stdin` would open it, and a pipe so opened may refuse a read that has to wait.
  const text = isatty(0) ? "" : readFileSync(0, "utf8");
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
      usage: "init [folder] [--hooks replace|integrate]",
      summary:
        "Make a repository join: its profile, its documents, the git hooks. Safe to run again. With --hooks, on the person's word: what becomes of a git hook of the repository's own.",
      run(args) {
        const { values, positionals } = parseArgs({
          args,
          options: { hooks: { type: "string" } },
          allowPositionals: true,
        });
        if (positionals.length > 1) throw new Error("init takes one folder at most");
        const hooks = OWN_HOOK_CHOICES.find((each) => each === values.hooks);
        if (values.hooks !== undefined && hooks === undefined)
          throw new Error(`--hooks takes ${OWN_HOOK_CHOICES.join(" or ")}, and "${values.hooks}" is neither`);
        init(positionals[0] ?? here(), log, hooks);
      },
    },
  ],
  [
    "work new",
    {
      usage: 'work new <slug> --lane quick|standard|planned [--title "<title>"] [--backlog <number>]',
      summary: "Open a work from the default branch: its file under docs/work/ and its branch.",
      run(args) {
        const { values, positionals } = parseArgs({
          args,
          options: { lane: { type: "string" }, title: { type: "string" }, backlog: { type: "string" } },
          allowPositionals: true,
        });
        const [slug, ...more] = positionals;
        if (slug === undefined || more.length > 0) throw new Error("work new takes one slug, such as add-login");
        if (values.lane === undefined) throw new Error("work new needs --lane quick, standard or planned");
        const { lane, title, backlog } = values;
        workNew(here(), { slug, lane, title, backlog, now: new Date() }, log);
      },
    },
  ],
  [
    "work lane",
    {
      usage: "work lane standard|planned",
      summary: "Have the current work take a larger lane. A lane is never made smaller.",
      run(args) {
        const [lane, ...more] = args;
        if (lane === undefined || more.length > 0) throw new Error("work lane takes one lane, standard or planned");
        workLane(here(), lane, log);
      },
    },
  ],
  [
    "work update",
    {
      usage: "work update",
      summary:
        "Bring the default branch into the current work with a merge, mending the conflicts of lessons; then the work is reviewed again.",
      run(args) {
        nothingMore("work update", args);
        workUpdate(here(), log);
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
      summary: "On the person's yes: record the work's review and verification, commit that and push the branch.",
      run(args) {
        nothingMore("work close", args);
        workClose(here(), new Date(), log);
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
        workReopen(here(), new Date(), log);
      },
    },
  ],
  [
    "work clear",
    {
      usage: "work clear",
      summary:
        "Clear what merged works left: their branches, origin's refs of them and their worktrees, where nothing is lost.",
      run(args) {
        nothingMore("work clear", args);
        workClear(here(), log);
      },
    },
  ],
  [
    "review record",
    {
      usage: "review record",
      summary: "Record the answers kept as the reviewers ended, and say what comes next.",
      run(args) {
        nothingMore("review record", args);
        reviewRecordKept(here(), log);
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
      usage: "lesson add project|machine|hub <topic>   (on stdin, one line each: Symptom: … / Cause: … / Do: …)",
      summary:
        "Write a lesson down: the project's, committed with the current work; this machine's, for what is true of its tools; or, in the hub's own repository, the hub's.",
      run(args) {
        const [store, topic, ...more] = args;
        if (store === undefined || topic === undefined || more.length > 0) {
          throw new Error("lesson add takes the store, project, machine or hub, and one topic, such as build");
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
        "Print the lessons, the project's, the machine's and the hub's, that hold any of the words, the closest first. With no word, name the topics.",
      run(args) {
        lessonFind(here(), args, log);
      },
    },
  ],
  [
    "topics",
    {
      usage: "topics [card]",
      summary: "Print when to consider what, or one card of the practice: code or security.",
      run(args) {
        if (args.length > 1) throw new Error("topics takes one card at most, such as code");
        topics(args[0], log);
      },
    },
  ],
  [
    "assess record",
    {
      usage: "assess record",
      summary:
        "Write the reports of the project from the answers kept as the assessors ended; after the last one, commit them with the work's outcome.",
      run(args) {
        nothingMore("assess record", args);
        assessRecordKept(here(), today(), log);
      },
    },
  ],
  [
    "assess",
    {
      usage: "assess [security] [quality]",
      summary:
        "Open the work of an assessment of the whole project, of its security, of the quality of its code, or of both where none is named; run the scans and build the assessors' packs.",
      run(args) {
        assess(here(), args, new Date(), log);
      },
    },
  ],
  [
    "levels set",
    {
      usage: "levels set strong model|effort <name>",
      summary:
        "On the person's word: give a level of the plugin's agents a model or an effort on this machine, for every project.",
      run(args) {
        const [level, part, name, ...more] = args;
        if (level === undefined || part === undefined || name === undefined || more.length > 0) {
          throw new Error("levels set takes a level, model or effort, and its name: strong effort high, for instance");
        }
        levelsSet(level, part, name, log);
      },
    },
  ],
  [
    "levels unset",
    {
      usage: "levels unset strong model|effort",
      summary: "On the person's word: have a level of the plugin's agents leave its model or its effort unsaid again.",
      run(args) {
        const [level, part, ...more] = args;
        if (level === undefined || part === undefined || more.length > 0) {
          throw new Error("levels unset takes a level and model or effort: strong effort, for instance");
        }
        levelsUnset(level, part, log);
      },
    },
  ],
  [
    "levels",
    {
      usage: "levels",
      summary: "Say which model and which effort each level of the plugin's agents is on this machine.",
      run(args) {
        nothingMore("levels", args);
        levels(log);
      },
    },
  ],
  [
    "hub",
    {
      usage: "hub [folder]",
      summary:
        "Say where the hub is on this machine. With a folder, on the person's word: name it as the hub, for every project.",
      run(args) {
        const [folder, ...more] = args;
        if (more.length > 0) throw new Error("hub takes one folder at most");
        if (folder === undefined) hub(log);
        else hubSet(here(), folder, log);
      },
    },
  ],
  [
    "relay",
    {
      usage: "relay",
      summary:
        "Print the line by which another session of the machine takes the person's latest message in this one as their word.",
      run(args) {
        nothingMore("relay", args);
        relay(here(), log, process.env.CLAUDE_CODE_SESSION_ID);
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
