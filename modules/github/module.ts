// The module `github`, which is on where the profile's `provider` names it. Another host is another module like it:
// `docs/hosts.md` says what one gives.

import { createRequire } from "node:module";
import type { Module } from "../../base/module.ts";
import { GH } from "./tools.ts";

const load = createRequire(import.meta.url);
const code = () => load("./github.ts") as typeof import("./github.ts");
const commands = () => load("./commands.ts") as typeof import("./commands.ts");

const github: Module = {
  name: "github",
  title: "a repository that is on GitHub",
  competences: [
    "Which addresses are GitHub's, an Enterprise server's among them",
    "Who can read the repository there, and the settings that the plugin wants there, read and put right: the merge, the default branch, the warnings of vulnerable dependencies",
    "What GitHub warns of in the dependencies, its open Dependabot alerts, and in the code, those of CodeQL, for the review of the upkeep",
    "How the pull request of a change is opened on the repository of `origin`, and given another text; whether it was merged, and which of its checks failed",
    "Which commands of gh a session may run, to read and to work on a pull request: every other is refused, a merge, an approval, the settings and the sign-in among them",
  ],
  without:
    "a pull request is opened by hand, nothing says what the host protects, and nothing here stops a command of the host's program",
  // What it may run is said in full where a command is refused.
  rules: () => ["Of `gh`, only read and propose, even when asked."],
  tools: [GH],
  host: {
    label: "GitHub",
    program: {
      name: "gh",
      refuses: (words) => commands().refuses(words),
      runs: () => commands().RUNS,
    },
    warnings: "Dependabot alerts",
    scan: "CodeQL",
    holds: (address) => code().isGitHub(address),
    asked: (root, seconds) => code().asked(root, seconds),
    propose: (change) => code().propose(change),
  },
};

export default github;
