// The module `guards`: what stops a session from doing by mistake what is the person's alone.

import { createRequire } from "node:module";
import { join } from "node:path";
import type { Module } from "../../base/module.ts";

const load = createRequire(import.meta.url);
const file = (name: string): string => join(import.meta.dirname, name);

const guards: Module = {
  name: "guards",
  title: "the guards on git and on the host",
  competences: [
    "No merge, no approval of a pull request and no push to the default branch by a session",
    "No change by a session of the host's settings, nor of a repository's collaborators, its secrets and the rules that protect its branches",
    "No change by a session of the account that it works as on the host nor of the rights of its sign-in, and no token of another account taken",
    "No history rewritten on the host, and no git hook skipped",
    "No command of the plugin that is the person's alone, as the one that changes the host's settings",
    "The form of a commit's first line, by Conventional Commits",
  ],
  without:
    "a session may merge, push to the default branch, change the host's settings and skip a hook, and only the host stops it; and it may work as another account that the host's program holds, which nothing stops, or ask for more rights there, which only the person's no in the browser stops",
  rules: ({ profile }) => [
    `Never merge, push to \`${profile.defaultBranch}\`, force-push, change host settings or sign-in, or skip a hook (\`--no-verify\`), even when asked.`,
  ],
  unpublished: "the default branch is the person's to push to: push the branch of the change, and they merge it",
  gitHooks: [
    { name: "pre-push", title: "the pre-push guard", file: file("pre-push") },
    { name: "commit-msg", title: "the commit check", file: file("commit-msg") },
  ],
  guards: {
    shell: (root, line, folder, powershell) =>
      (load("./shell.ts") as typeof import("./shell.ts")).lineRefused(root, line, folder, powershell),
  },
};

export default guards;
