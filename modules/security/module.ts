// The module `security`: what reads a change and a project for holes, by scanners and by agents.

import { createRequire } from "node:module";
import { join } from "node:path";
import type { Module } from "../../base/module.ts";
import { point } from "../../base/report.ts";
import { KEYS, settingsOf } from "./settings.ts";
import { GITLEAKS, OSV } from "./tools.ts";

const load = createRequire(import.meta.url);
const change = () => load("./change.ts") as typeof import("./change.ts");
const project = () => load("./project.ts") as typeof import("./project.ts");
const file = (name: string): string => join(import.meta.dirname, name);

const security: Module = {
  name: "security",
  title: "the security of a change and of the whole project",
  competences: [
    "The card on security, which its two agents hold the code against",
    "The changes that are read for security, by the paths that they touch: authentication, secrets, dependencies, pipelines, data schemas, and those that the profile lists",
    "Secrets, looked for in every commit as it is made and in the commits of a change (gitleaks)",
    "Known vulnerabilities that a change brings in with its dependencies (OSV-Scanner), and those that the person took",
    "Those that the project holds today, by the scan of the folder and by the warnings of the host, for the review of the upkeep",
    "What the host's own scan of the code found and nobody closed, for the same review",
    "The assessment of the whole project's security",
    "What stays off a repository that anyone can read",
  ],
  without: "nothing looks for secrets or known vulnerabilities, and no agent reads a change for security",
  agents: ["security-reviewer", "security-assessor"],
  documents: ["docs/security"],
  tools: [GITLEAKS, OSV],
  keys: KEYS,
  cards: [
    { name: "security", file: file("security.md"), use: "card", readers: ["security-reviewer", "security-assessor"] },
  ],
  doctor: {
    project: (at) => [
      point(
        "sensitivePaths",
        "the paths that are always read for security",
        settingsOf(at).sensitivePaths.length > 0
          ? null
          : "`sensitivePaths` in the profile names none, and the security reviewer is called by the names of the files alone. The person says which hold sign-in, permissions, money or personal data",
      ),
    ],
  },
  gitHooks: [{ name: "pre-commit", title: "the secret check", file: file("pre-commit") }],
  gates: [
    { name: "secrets", order: 10, run: ({ root }, asked) => change().secretsGate(root, asked) },
    {
      name: "vulnerabilities",
      order: 20,
      run: (at, asked, changed) => change().vulnerabilitiesGate(at, asked, changed),
    },
  ],
  reviewers: [
    {
      agent: "security-reviewer",
      always: false,
      reasons: (at, changed) =>
        (load("./paths.ts") as typeof import("./paths.ts")).sensitiveReasons(changed, settingsOf(at).sensitivePaths),
      what: "security",
      confidential: true,
    },
  ],
  assessors: [
    {
      agent: "security-assessor",
      kind: "security",
      what: "the security",
      report: "docs/security/assessment.md",
      reportTitle: "Security assessment",
      headings: ["Summary", "Findings", "Weak points", "Not read"],
      days: (at) => settingsOf(at).securityAssessmentDays,
      measure: (at, folder) => project().scansOf(at, folder),
      pack: (at, tracked) => project().packOf(at, tracked),
      confidential: true,
    },
  ],
  upkeep: (at) => ({ project: [...project().upkeepOfDependencies(at), ...project().upkeepOfCode(at)], machine: [] }),
  packages: (tree, keep) => (load("./packages.ts") as typeof import("./packages.ts")).packagesIn(tree, keep),
};

export default security;
