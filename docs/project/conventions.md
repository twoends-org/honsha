# Conventions

## Key facts

- **Naming**: files and folders in lower case with hyphens (`hook-agent-stop.ts`, `git-hooks.ts`); a test sits beside
  its file as `<name>.test.ts`; imports name the `.ts` file itself. A command of `honsha` has its file in
  `scripts/commands/`, a hook of the session its own `scripts/hook-<event>.ts`.
- **Boundaries**: `scripts/lib/` imports nothing of `scripts/commands/` or of the hooks, but for `testing.ts`, which
  the tests alone read; the commands and the hooks import `scripts/lib/`. A command imports another's file for a part
  of that one's work, and a hook a command's file for what the command does for it too, as keeping a reviewer's
  answer; nothing imports a hook or `scripts/cli.ts`. Git is started only by `scripts/lib/git.ts`, and any other
  program only through `scripts/lib/programs.ts`, by the host's name and never by one that a project's folder holds.
  A worktree's folder is deleted by Node.js, which follows no link, and git then forgets the worktree: never
  `git worktree remove` on a folder that is there, which on Windows follows a junction out of it. A work's worktree
  is removed so by `removeWorktree` in `scripts/lib/worktrees.ts`, and the scan's copy by `scanBefore` in
  `scripts/commands/scans.ts`.
  `scripts/start.mjs` imports nothing of the plugin's until it knows that Node.js can run it.
- **Validation**: every file of one JSON object that a person writes or edits (`honsha.json`, `levels.json`,
  `hub.json`) goes through `parseObject` in `scripts/lib/json.ts`, whose error names the file and where it breaks and
  repeats none of its text, and an error that names a key of one of these files repeats it only as a plain word,
  through `shownKey`; OSV-Scanner's report goes through `parseObject` too; the plugin's own records in git's folder
  (the `meta.json` of a review round and of an assessment) go through `readRecord` there, which checks the fields that
  the code reads and ends its error with the way out; the profile's keys in `scripts/lib/profile.ts`, which refuses a
  key that it does not know and a path that climbs with `..`; what the platform gives a hook through `readInput` in
  `scripts/lib/hook.ts`, each field checked in the hook that reads it, and in a project that has joined a guard
  refuses an input that it cannot read; a reviewer's answer in `scripts/lib/review.ts`; a lesson's form and size in
  `scripts/lib/lessons.ts`; the arguments of a command in `scripts/cli.ts`, with `parseArgs` for the two that take
  options, `init` and `work new`, and by their place for the others, which refuse what they do not take.

## Commits

Conventional Commits: `<type>(<scope>): <subject>`, the subject imperative, lower case, with no full stop; the scope
is left out where it says nothing. The `commit-msg` hook that the plugin places refuses a first line in another form.

## Rules

- Every script opens with a comment that says what it is for: the code is read by sessions and by reviewers that
  start with a fresh context.
- TypeScript that Node.js strips and runs as it is (`erasableSyntaxOnly`, strict, no unchecked index): no syntax that
  would need a build.
- `pnpm check` must pass: the types (`tsc`), the lint (`oxlint`), nothing exported or installed and never used
  (`knip`), and the format (`prettier`, lines of 120). `pnpm format` rewrites the files in that format.
- The tests say what the scripts do. A test runs in a home and a git of its own (`scripts/lib/testing.ts`), never in
  the person's.
- A change of what a session reads (a skill, an agent, the start context, the first principles, or what a hook or a
  command tells the session to do next) runs the evals once for each case before it is called done:
  `pnpm evals --runs 1 --ablation none`. A version that is published runs them three times for each case, with and
  without the plugin. Each run is a call to a model, so they are no part of `verify`.
- What the plugin writes for sessions and for people is in English, and names no person's project, no client and no
  machine.
- The README names only what exists, and changes with the change that makes it untrue.
- The pipeline (`.github/workflows/check.yml`) runs on Linux alone: each action is held to a commit, and each scanner
  that it installs to the digest of its file.
