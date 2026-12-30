// The module `setup`: how a repository joins, what its profile says, and what the plugin finds here. It is the one
// module that no project turns off.

import { createRequire } from "node:module";
import { parseArgs } from "node:util";
import { OWN_HOOK_CHOICES } from "../../base/git-hooks.ts";
import type { Module } from "../../base/module.ts";
import { KEYS } from "./settings.ts";

const load = createRequire(import.meta.url);
const joining = () => load("./init.ts") as typeof import("./init.ts");
const settings = () => load("./host-settings.ts") as typeof import("./host-settings.ts");

const setup: Module = {
  name: "setup",
  title: "how a repository joins, and how it stands",
  always: true,
  competences: [
    "The join of a repository: its profile, its documents, its git hooks",
    "The modules, which of them are on in a project, and what it goes without where one is off",
    "The state of the machine and of the project, with how to put right what is missing",
    "The standard: what a project is best like, point by point, and the ones that the person gave up",
    "What the host protects and who can read the repository there, and how the person puts its settings right",
    "The model and the effort of each activity, and the cards of the practice",
  ],
  without: "nothing of the plugin runs",
  documents: ["docs/project"],
  start: (at) => (load("./topics.ts") as typeof import("./topics.ts")).topicsLine(at),
  doctor: {
    project: (at, _, asksHost) => [
      ...(load("./standard.ts") as typeof import("./standard.ts")).standardLines(at),
      ...(load("./host-lines.ts") as typeof import("./host-lines.ts")).projectLines(at, asksHost),
    ],
  },
  keys: KEYS,
  commands: [
    {
      name: "init",
      takes: "[folder] [--without <module>,<module>] [--hooks replace|integrate] [--branch <name>]",
      summary:
        "Make a repository join: its profile, its documents, the git hooks. The first time it refuses a repository with no commit, off the branch that the person merges into, or with something uncommitted; it is safe to run again. With --without, on the person's word: the modules that the project leaves out. With --hooks, on the person's word: what becomes of a git hook of the repository's own. With --branch, on their word: the branch that they merge into, where it is not the one detected.",
      run(args, folder, log) {
        const { values, positionals } = parseArgs({
          args,
          options: { without: { type: "string" }, hooks: { type: "string" }, branch: { type: "string" } },
          allowPositionals: true,
        });
        if (positionals.length > 1) throw new Error("init takes one folder at most");
        const hooks = OWN_HOOK_CHOICES.find((each) => each === values.hooks);
        if (values.hooks !== undefined && hooks === undefined)
          throw new Error(`--hooks takes ${OWN_HOOK_CHOICES.join(" or ")}, and "${values.hooks}" is neither`);
        const without = values.without?.split(",").map((name) => name.trim());
        joining().init(positionals[0] ?? folder, log, { hooks, branch: values.branch, without });
      },
    },
    {
      name: "modules",
      takes: "",
      summary: "Name the plugin's modules, what each is for, and which are off in this project.",
      run: (_, folder, log) => (load("./modules.ts") as typeof import("./modules.ts")).modules(folder, log),
    },
    {
      name: "topics",
      takes: "[card]",
      summary: "Print when to consider what, or one card of the practice.",
      run(args, folder, log) {
        if (args.length > 1) throw new Error("topics takes one card at most, such as code");
        (load("./topics.ts") as typeof import("./topics.ts")).topics(folder, args[0], log);
      },
    },
    {
      name: "levels",
      takes: "[--json]",
      summary:
        "Say which model and which effort each activity of this project is at: plan, code and review. With --json, as one object, for another program.",
      run(args, folder, log) {
        const { values } = parseArgs({ args, options: { json: { type: "boolean" } } });
        (load("./levels.ts") as typeof import("./levels.ts")).levels(folder, log, values.json === true);
      },
    },
    {
      name: "times",
      takes: "",
      summary:
        "Print how long the last runs of the checks, rounds of review and publications took here, one JSON object a line, in the order in which they were kept. The plugin keeps them in git's folder on this machine.",
      run: (_, folder, log) => (load("../../base/times.ts") as typeof import("../../base/times.ts")).times(folder, log),
    },
    {
      name: "host",
      takes: "",
      summary:
        "Say where the repository's settings on its host differ from what the plugin wants: how a pull request is merged, what becomes of its branch, the protection of the default branch and whom it lets pass, the warnings of vulnerable dependencies. It changes nothing, and gives the line with which the person puts them right, or has noted for the sessions what the host shows to an administrator alone.",
      run: (_, folder, log) => settings().showSettings(folder, log),
    },
    {
      name: "host apply",
      takes: "",
      persons: true,
      summary:
        "The person alone runs it, and a session never does: put right on the host each setting that differs, and note for the sessions what the host shows to an administrator alone. It takes nobody out of those that a rule lets pass. What the host does not offer to the repository, as by its plan, is said and stops nothing.",
      run: (_, folder, log) => settings().applySettings(folder, log),
    },
    {
      name: "doctor",
      takes: "[--read-only] [--project] [--without-host] [--json]",
      summary:
        "Say which tools the plugin finds on this machine and what this project lacks, by each module that is on, with how to install what is missing; of a project on a host that it knows, how its settings stand and whether the profile says who can read it. It places the plugin's git hooks where they are missing or old; with --read-only it says so of them and changes nothing in the project. With --project it looks at nothing of the machine; with --without-host it asks the repository's host nothing, and says so of each thing that it does not know then. With --json, it says it as one object, for another program.",
      run(args, folder, log) {
        const { values } = parseArgs({
          args,
          options: {
            "read-only": { type: "boolean" },
            project: { type: "boolean" },
            "without-host": { type: "boolean" },
            json: { type: "boolean" },
          },
        });
        const options = {
          writes: values["read-only"] !== true,
          looksAtMachine: values.project !== true,
          asksHost: values["without-host"] !== true,
          json: values.json === true,
        };
        (load("./doctor.ts") as typeof import("./doctor.ts")).doctor(folder, log, options);
      },
    },
  ],
};

export default setup;
