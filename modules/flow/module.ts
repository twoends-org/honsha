// The module `flow`: how a change begins, goes on and ends, from a request to a branch that the person can merge.

import { createRequire } from "node:module";
import { parseArgs } from "node:util";
import type { Module } from "../../base/module.ts";

const load = createRequire(import.meta.url);
const open = () => load("./open.ts") as typeof import("./open.ts");
const update = () => load("./update.ts") as typeof import("./update.ts");
const close = () => load("./close.ts") as typeof import("./close.ts");
const keeper = () => load("./keeper.ts") as typeof import("./keeper.ts");
const upkeep = () => load("./upkeep.ts") as typeof import("./upkeep.ts");

export const FOLLOW = "honsha work wait";

const flow: Module = {
  name: "flow",
  title: "the workflow, from a request to a change that the person merges",
  competences: [
    "One request is one piece of work: a file under `docs/work/` and a branch",
    "Three lanes, by how much a change can harm: quick, standard and planned",
    "The analysis of a large request, and its division into works that are merged one at a time",
    "The plan, which the person approves before any code is written, and which no edit goes before",
    "The check and the close: what was verified, what departed from the plan, what is left over",
    "The pull request followed until the person merged or closed it, or until a check of it failed, which the session corrects",
    "The default branch brought into a work, and what merged works leave behind cleared",
  ],
  without:
    "a change needs no work, no lane and no plan, and the session writes down for the review what the person asked",
  keeper: {
    open: (project) => keeper().openWork(project),
    asked: (project, log) => keeper().askedOf(project, log),
    ownOpen: (project, slug) => keeper().ownOpen(project, slug),
    isOwn: (project, slug) => keeper().isOwn(project, slug),
    start: ({ root, profile }) => (load("./base.ts") as typeof import("./base.ts")).baseOf(root, profile.defaultBranch),
    own: (project, about, now, log) => keeper().ownWork(project, about, now, log),
    begins: "A work is opened with `honsha work new`, as the skill `honsha:work` says",
    oncePassed: "Go on to finish the work.",
    elsewhere: "a work of its own",
  },
  documents: ["docs/work"],
  accounts: ["docs/work"],
  pullRequests: true,
  follows: FOLLOW,
  unpublished: "a change ends as its open work does, and the person merges it",
  rules: () => ["Change nothing outside a piece of work: before the first change, follow the skill `honsha:work`."],
  guards: { edit: (root, path) => (load("./edits.ts") as typeof import("./edits.ts")).editRefused(root, path) },
  upkeep: (project, since) => upkeep().upkeepOfWorks(project, since),
  commands: [
    {
      name: "work new",
      takes: '<slug> --lane quick|standard|planned [--title "<title>"] [--reference "<what it answers>"]',
      summary:
        "Open a work from the default branch, first brought to where the profile's host has it: its file under docs/work/ and its branch. It then deletes the empty branch that it started from, and clears what merged works left.",
      run(args, folder, log) {
        const { values, positionals } = parseArgs({
          args,
          options: { lane: { type: "string" }, title: { type: "string" }, reference: { type: "string" } },
          allowPositionals: true,
        });
        const [slug, ...more] = positionals;
        if (slug === undefined || more.length > 0) throw new Error("work new takes one slug, such as add-login");
        if (values.lane === undefined) throw new Error("work new needs --lane quick, standard or planned");
        const { lane, title, reference } = values;
        open().workNew(folder, { slug, lane, title, reference, now: new Date() }, log);
      },
    },
    {
      name: "work plan",
      takes: "",
      summary:
        "Before the person reads it: say what the plan of the current work lacks, and which other open works write the paths that it names.",
      run: (_, folder, log) => (load("./plan.ts") as typeof import("./plan.ts")).workPlan(folder, log),
    },
    {
      name: "work lane",
      takes: "standard|planned",
      summary:
        "Have the current work take a larger lane, and leave under Deviations a line that waits for the reason. The command makes none smaller.",
      run(args, folder, log) {
        const [lane, ...more] = args;
        if (lane === undefined || more.length > 0) throw new Error("work lane takes one lane, standard or planned");
        open().workLane(folder, lane, log);
      },
    },
    {
      name: "work update",
      takes: "",
      summary:
        "Bring the default branch into the current work with a merge, mending the conflicts that a module knows how to; then the work is reviewed again.",
      run: (_, folder, log) => update().workUpdate(folder, log),
    },
    {
      name: "work check",
      takes: "",
      summary:
        "Say what the current work lacks before it can be closed, then pass it through its gates. Where they pass, it says whether the work is closed at once or in which cases it waits for the person's yes. It makes no commit.",
      run: (_, folder, log) => close().workCheck(folder, log),
    },
    {
      name: "work close",
      takes: "",
      summary:
        "Record the work's review and verification, commit that and push the branch: once `honsha work check` passed, and on the person's yes in the cases that it names.",
      run: (_, folder, log) => close().workClose(folder, new Date(), log),
    },
    {
      name: "work wait",
      takes: "",
      summary:
        "In the background, once the pull request of a closed work is open: wait until the person merged it or closed it, or a check of it failed, and say which, with what comes next. It ends by itself after a day.",
      run: (_, folder, log) => (load("./wait.ts") as typeof import("./wait.ts")).workWait(folder, log),
    },
    {
      name: "work reopen",
      takes: "",
      summary:
        "Open a closed work again, for what the person asks of it before they merge, or to correct a check that failed on its pull request.",
      run: (_, folder, log) => close().workReopen(folder, new Date(), log),
    },
    {
      name: "work clear",
      takes: "",
      summary:
        "Clear what merged works left: their branches, origin's refs of them and their worktrees. A work is merged where the default branch holds its file and the whole of its branch, or all that the branch changes in commits of its own, as after a squash; one of which that is not sure is named and left. Then, for a work that was closed in this clone and is merged, it runs the commands of the profile's `publish`, once for a merge.",
      run: (_, folder, log) => update().workClear(folder, log),
    },
  ],
};

export default flow;
