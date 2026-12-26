// The module `github`: what is particular to a repository on GitHub. It is on where the profile's `provider` names it.
// Another host is another module like this one: `docs/hosts.md` says what it gives.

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
    "What GitHub warns of in the dependencies, its open Dependabot alerts, for the review of the upkeep",
    "How the pull request of a change is opened on the repository of `origin`, and given another text",
    "Which commands of gh a session may run, to read and to work on a pull request, for the guards to refuse every other",
  ],
  without: "a pull request is opened by hand, and nothing says what the host protects",
  tools: [GH],
  host: {
    label: "GitHub",
    program: "gh",
    warnings: "Dependabot alerts",
    holds: (address) => code().isGitHub(address),
    asked: (root, seconds) => code().asked(root, seconds),
    propose: (change) => code().propose(change),
    refuses: (words) => commands().refuses(words),
    get runs() {
      return commands().RUNS;
    },
  },
};

export default github;
