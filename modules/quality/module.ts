// The module `quality`: what good code is here, and the checks that a change passes to show it.

import { createRequire } from "node:module";
import { join } from "node:path";
import type { Module } from "../../base/module.ts";
import { projectAt } from "../../base/project.ts";
import { asCode } from "../../base/text.ts";
import { KEYS, settingsOf } from "./settings.ts";

const load = createRequire(import.meta.url);
const checks = () => load("./coverage.ts") as typeof import("./coverage.ts");
const slow = () => load("./slow.ts") as typeof import("./slow.ts");
const lines = () => load("./doctor.ts") as typeof import("./doctor.ts");
const file = (name: string): string => join(import.meta.dirname, name);

/** The heading under which the assessor names what it happened to see of the security, which is another's to assess. */
const SECURITY = "Security";

const quality: Module = {
  name: "quality",
  title: "the quality of the code and the project's checks",
  competences: [
    "The first principles, which every session and every reviewer receives, and the index of when to consider what",
    "The card on code: simplicity, tests, errors, names",
    "The project's own checks, by the commands of `verify`, which a change passes while its reviewers read and before its end, once for the same files",
    "How many of the lines that a change adds its tests run",
    "The assessment of the quality of the whole project's code",
  ],
  without: "no check runs before a change is reviewed or ends, and nobody holds its code against the cards",
  agents: ["quality-assessor"],
  documents: ["docs/quality"],
  keys: KEYS,
  cards: [
    { name: "principles", file: file("first-principles.md"), use: "start", readers: "all" },
    { name: "index", file: file("index.md"), use: "index", readers: ["quality-assessor"] },
    { name: "code", file: file("code.md"), use: "card", readers: ["reviewer", "quality-assessor"] },
  ],
  start: (project) => [
    settingsOf(project).verify.length === 0
      ? "`verify` in `honsha.json` is empty: ask the person for the project's checks, and add them."
      : // The commands are the profile's to name: a line that listed them would grow with them.
        "`honsha verify` runs the project's checks.",
    "Before you write code, read what it is held to: `honsha topics code`.",
  ],
  doctor: { project: (project) => lines().qualityLines(project) },
  gates: [
    {
      name: "checks",
      order: 30,
      meanwhile: (project) => checks().checksTold(project),
      run: (project, _, __, log, stopAt) => checks().checksGate(project, log, stopAt),
    },
    {
      name: "coverage",
      order: 40,
      meanwhile: (project) => checks().coverageTold(project),
      run: (project, change) => checks().coverageGate(project, change),
    },
  ],
  assessors: [
    {
      agent: "quality-assessor",
      kind: "quality",
      what: "the quality of the code",
      reportTitle: "Quality assessment",
      report: "docs/quality/assessment.md",
      headings: ["Summary", "Findings", SECURITY, "Not read"],
      days: (project) => settingsOf(project).qualityAssessmentDays,
      measure: () => ({ said: [], pack: [], tell: null }),
      pack: (project) => {
        const { verify } = settingsOf(project);
        const named = verify.length > 0 ? verify.map(asCode).join(", ") : "none is set";
        return ["## The project's checks", "", `Nobody ran them for you: ${named}.`, ""];
      },
      confidential: false,
      unsaid: SECURITY,
    },
  ],
  commands: [
    {
      name: "verify",
      takes: "",
      summary:
        "Run the project's checks, the commands of the profile's `verify`, and keep what they print out of the session.",
      run(_, folder, log) {
        const project = projectAt(folder);
        const { runVerify } = load("./run.ts") as typeof import("./run.ts");
        const commands = settingsOf(project).verify;
        const started = Date.now();
        const { passed } = runVerify(project.root, commands, log);
        const took = Date.now() - started;
        // What passed before on the same files is not to be taken after a run that failed on them.
        if (!passed) (load("./passed.ts") as typeof import("./passed.ts")).forgetPassed(project.root);
        slow().keepChecks(project.root, { key: "verify", commands, took, passed, reused: false }, log);
        if (!passed) throw new Error("the project's checks fail");
      },
    },
  ],
};

export default quality;
