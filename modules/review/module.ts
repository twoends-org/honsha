// The module `review`: a change read by agents with a fresh context, round after round until none finds a problem.

import { createRequire } from "node:module";
import { isKept } from "../../base/keeper.ts";
import type { Module } from "../../base/module.ts";
import { projectAt } from "../../base/project.ts";
import { checksHeld, KEYS, OTHERS_FIRST, publishes } from "./settings.ts";

const load = createRequire(import.meta.url);
const rounds = () => load("./rounds.ts") as typeof import("./rounds.ts");
const standing = () => load("./standing.ts") as typeof import("./standing.ts");

const review: Module = {
  name: "review",
  title: "the review of a change by agents with a fresh context",
  competences: [
    "The pack that the reviewers start from: the change, what the person asked, what the gates found, and never the author's account",
    "The project's checks, run while the reviewers read: a round passes only where they pass on its commit too, and one that a reviewer fails stops them",
    "Rounds until none finds a real problem; at each third that fails in a row the author stops, and the person says whether the change is made smaller, goes on or is given up",
    "The answers of the reviewers, kept as their agents end, so that the author carries no verdict",
    "What the last round left open and did not verify, for the person to hear",
    "The publication of a change that no work holds, as one commit, once its checks and its review passed on that very commit",
  ],
  without: "no agent reads a change before it ends",
  agents: ["reviewer"],
  keys: KEYS,
  reviewers: [{ agent: "reviewer", always: true, reasons: () => [], what: "", confidential: false }],
  rules: (project) => [
    ...(isKept(project)
      ? []
      : [
          "End no change that was not reviewed: `honsha review ask`, then `honsha review`, round after round until one passes or a command says to stop.",
        ]),
    ...(publishes(project) ? [OTHERS_FIRST] : []),
  ],
  pack: (project, agent) => rounds().reviewPack(project, agent),
  answer: (project, agent, answer) => rounds().reviewKeep(project, agent, answer),
  awaits: checksHeld,
  verdict: (project, asked) => standing().verdictOn(project, asked),
  wasRead: (project) => standing().wasRead(project),
  leftOpen: (project, record) => (load("./left-open.ts") as typeof import("./left-open.ts")).leftOpen(project, record),
  commands: [
    {
      name: "review ask",
      takes: "",
      summary:
        "Where the project keeps no work: write down, from stdin, what the person asked of the change under way, whole, under a first line that names the change, with what must hold at the end as a numbered list, for its reviewers.",
      run: (_, folder, log) => rounds().reviewAsk(projectAt(folder), log),
    },
    {
      name: "review checks",
      takes: "",
      summary:
        "Run the project's checks on the commit of the round that is open, while its reviewers read: a round whose checks fail fails.",
      run: (_, folder, log) => rounds().reviewChecks(folder, log),
    },
    {
      name: "review record",
      takes: "",
      summary:
        "Record the answers kept as the reviewers ended, stop the checks of a round that these failed, and say what comes next.",
      run: (_, folder, log) => rounds().reviewRecord(folder, log),
    },
    {
      name: "review",
      takes: "",
      summary:
        "Record the answers kept of the last round, look for secrets and known vulnerabilities, build the pack, and name the checks and the reviewers to start.",
      run: (_, folder, log) => rounds().review(folder, log),
    },
    {
      name: "publish",
      takes: "",
      summary:
        "Where the project's changes are made on the default branch: push the change as one commit, under the first line of what was asked, once its checks and its review passed on this very commit, and those of the host that the profile's `publishChecks` names on the one that goes out, then run the commands of the profile's `publish`, where the folder holds that commit and nothing else. It stops where a commit of the change is of another author.",
      run: (_, folder, log) => (load("./publish.ts") as typeof import("./publish.ts")).publish(folder, log),
    },
  ],
};

export default review;
