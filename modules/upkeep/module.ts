// The module `upkeep`: the look at the whole project that no single change gives, from time to time.

import { createRequire } from "node:module";
import { dayOf } from "../../base/days.ts";
import type { Module } from "../../base/module.ts";
import { daysKey } from "../../base/profile.ts";
import { projectAt } from "../../base/project.ts";

const load = createRequire(import.meta.url);
const assess = () => load("./assess.ts") as typeof import("./assess.ts");
const upkeepOf = () => load("./upkeep.ts") as typeof import("./upkeep.ts");
const due = () => load("./due.ts") as typeof import("./due.ts");

const upkeep: Module = {
  name: "upkeep",
  title: "the periodic review of a whole project",
  competences: [
    "The assessments of the whole project, each by an agent with a fresh context: what each reads, its report, when the next is due",
    "The review of the upkeep: what is outdated, said twice, left over or left open, since the last one",
    "The checks that were put off to a day, and the notes that sessions left outside their changes",
    "What would be better taken away, or made by a script in place of a text",
  ],
  without: "nothing says that a review of the whole project is due, and none can be made",
  keys: { upkeepReviewDays: daysKey(30) },
  start: (project, today) => due().dueLines(project, today),
  doctor: { project: (project, today) => due().upkeepLines(project, today) },
  after: (project) => due().firstAssessment(project),
  pack: (project, agent) => assess().assessPack(project, agent),
  answer: (project, agent, answer) => assess().assessKeep(project, agent, answer),
  commands: [
    {
      name: "assess record",
      takes: "",
      summary:
        "Write the reports of the project from the answers kept as the assessors ended; after the last one, commit them.",
      run: (_, folder, log) => assess().assessRecord(folder, dayOf(new Date()), log),
    },
    {
      name: "assess",
      takes: "[security] [quality]",
      summary:
        "Begin an assessment of the whole project, of its security, of the quality of its code, or, where none is named, of each that the profile does not ask to leave out by 0 days: run the scans and build the assessors' packs. One that is under way is taken up as it began. On a host that the plugin knows it starts no assessment of the security of a repository that anyone can read while the profile does not say `public`.",
      run: (args, folder, log) => assess().assess(folder, args, new Date(), log),
    },
    {
      name: "upkeep record",
      takes: "<commit>",
      summary:
        "Keep that the review of the upkeep is done, of the project as it was at the commit that `honsha upkeep` printed: the next one reads what came after it.",
      run(args, folder, log) {
        upkeepOf().upkeepRecord(projectAt(folder), args.join(" "), dayOf(new Date()), log);
      },
    },
    {
      name: "upkeep",
      takes: "[all]",
      summary:
        "Print what a review of the project's upkeep reads, since the last one or, with `all`, since ever: what is wrong, double, old, left over or left open. It judges nothing and changes nothing.",
      run(args, folder, log) {
        if (args.length > 1 || (args[0] !== undefined && args[0] !== "all"))
          throw new Error("upkeep takes `all`, or nothing");
        upkeepOf().upkeep(projectAt(folder), args[0] === "all", log);
      },
    },
  ],
};

export default upkeep;
