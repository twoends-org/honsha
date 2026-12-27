// The module `dependencies`: how a package comes into a project, moves to another version or leaves.

import { createRequire } from "node:module";
import { parseArgs } from "node:util";
import type { Module } from "../../base/module.ts";
import { KEYS } from "./settings.ts";

const load = createRequire(import.meta.url);

const dependencies: Module = {
  name: "dependencies",
  title: "adding, updating and removing the project's dependencies",
  competences: [
    "Whether a package is worth taking, and what to ask of one before it comes in",
    "The packages that a change adds, takes away or has at another version, the indirect ones too",
    "The other branches that touch a file of dependencies, since two changes of one lockfile undo each other",
    "What can be updated, by the command of the project's own package manager",
  ],
  without: "a session adds and updates packages by its own judgement alone",
  keys: KEYS,
  doctor: { project: (at) => (load("./standard.ts") as typeof import("./standard.ts")).standardLines(at) },
  commands: [
    {
      name: "dependencies",
      takes: "",
      summary:
        "Of the change under way, name the other branches that the default one does not hold and that change a file of dependencies, and the packages that it adds, takes away or has at another version, the indirect ones too. It judges nothing and refuses nothing.",
      run: (_, folder, log) =>
        (load("./dependencies.ts") as typeof import("./dependencies.ts")).dependencies(folder, log),
    },
    {
      name: "outdated",
      takes: "[--json]",
      summary:
        "Run the commands of the profile's `outdated`, which list the dependencies that can be updated, and print what they say. It judges nothing; what it runs asks the packages' registry. With --json, it says it as one object, for another program.",
      run(args, folder, log) {
        const { values } = parseArgs({ args, options: { json: { type: "boolean" } } });
        (load("./outdated.ts") as typeof import("./outdated.ts")).outdated(folder, log, values.json === true);
      },
    },
  ],
};

export default dependencies;
