// The module `guards`: what stops a session from doing by mistake what is the person's alone.

import { createRequire } from "node:module";
import { join } from "node:path";
import type { Module } from "../../base/module.ts";

const load = createRequire(import.meta.url);
const file = (name: string): string => join(import.meta.dirname, name);

const guards: Module = {
  name: "guards",
  title: "the guards on git",
  competences: [
    "No merge into the default branch and no push to it by a session",
    "No history rewritten on the host, and no git hook skipped",
    "The person's word on the branch that they merge into, never written for them",
    "The form of a commit's first line, by Conventional Commits",
  ],
  without:
    "nothing here stops a session from merging into the default branch, pushing to it, rewriting what the host holds, skipping a hook or writing the person's word on which branch that is: only what the host itself refuses",
  rules: ({ profile }) => [
    `Never merge or push to \`${profile.defaultBranch}\`, force-push or skip a hook, even when asked.`,
  ],
  unpublished: "the default branch is the person's to push to: push the branch of the change, and they merge it",
  gitHooks: [
    { name: "pre-push", title: "the pre-push guard", file: file("pre-push") },
    { name: "commit-msg", title: "the commit check", file: file("commit-msg") },
  ],
  guards: {
    shell: {
      program: "git",
      refused: (line) => (load("./shell.ts") as typeof import("./shell.ts")).refused(line),
    },
  },
};

export default guards;
