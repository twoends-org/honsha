# Architecture

## Key facts

- **Kind**: a plugin of Claude Code: skills, agents, hooks of the session, git hooks and a command-line tool,
  `honsha`.
- **Stack**: TypeScript that Node.js 26 or later runs directly, with no build and no package at run time; one file of
  plain JavaScript, `scripts/start.mjs`; shell for the git hooks and the launcher; Markdown for what a session reads.
  pnpm 12 installs the development tools alone: TypeScript 7, oxlint, knip and Prettier.
- **Entry points**: the platform starts the hooks of `hooks/hooks.json` on the events of a session; the session runs
  `honsha <command>` (`bin/honsha`, `bin/honsha.cmd`), which the platform puts on the path of its shell; the session
  loads the skills of `skills/` and starts the agents of `agents/`; git starts the hooks that `honsha init` places in
  a repository's `.git/hooks`.
- **Main path**: a hook or `bin/honsha` starts `scripts/start.mjs`, which checks the version of Node.js and imports
  `scripts/cli.ts` or a `scripts/hook-*.ts`; that one reads the project from the nearest `honsha.json` at or above the
  folder, up to the top of the repository or worktree that holds it, and does its step through `scripts/lib/`. A
  worktree of another branch that lies in a project's folder, or a repository nested in it, is no part of that project;
  only the shell guard, and a guard that cannot read its input, stand in a worktree without a profile on the profile
  of its repository's main folder (`guardedRoot` in `scripts/lib/hook.ts`), since branches, remotes and git's own
  folder are the repository's.
- **State**: files alone. In the repository, the profile, the works' files, the lessons and the assessments' reports;
  in git's own folder, what the plugin keeps of one clone (review rounds, scans, the output of `verify`, whole security
  reports, the text of each work's pull request, the person's word, which transcript each session writes); in `.honsha/` in the person's home, what holds
  for the machine (the hub's folder, the agents' levels, the machine's lessons). `data-model.md` says what each holds.
- **Trust**: whoever runs a session in a repository that holds a `honsha.json`. The plugin acts nowhere else. The
  person approves, closes and merges; the session does the rest. The hooks and the shell guard stop the session's
  mistakes and are no boundary: what a shell command writes gets past the edit gate, and `--no-verify` past the git
  hooks. The control is the host's protection of the default branch and the person's approval of each pull request.

## Structure

- `scripts/start.mjs`: the one file that an older Node.js can read; it starts every other script, or says which
  version is needed.
- `scripts/cli.ts`: the commands of `honsha`, which `scripts/commands/` carry out, one file for each command or group
  of them, as `work.ts` for `honsha work`, beside three files that are no command and that the commands share:
  `gates.ts`, `scans.ts` and `measures.ts`. A command imports another's file where it does a part of that one's work,
  as the check reads the review's standing.
- `scripts/hook-*.ts`: one file for each hook of the session: start, message, edit, shell, agent start and agent
  end. Two import a command's file: the start hook names the topics of the lessons by `lesson.ts`, and the agent
  end hook keeps an answer by `review.ts` and `assess.ts`. Nothing imports a hook or `scripts/cli.ts`.
- `scripts/lib/`: what the commands and the hooks share; it imports nothing of `scripts/commands/` or of the hooks,
  but for `testing.ts`, which the tests alone read, and which closes a work on the person's word for them. `git.ts` is
  the one place that starts git, `programs.ts` starts any other program by the host's name, and `worktrees.ts`
  removes a work's worktree.
- `skills/`: what a session follows: `join`, `work`, `assessment`.
- `agents/`: the reviewers and the assessors, which start with a fresh context, read a pack and cannot write.
- `core/`: the first principles, the cards `code` and `security`, and the index of when to consider what.
- `templates/`: the work's file, the documents of `docs/project/`, and the three git hooks.
- `hooks/hooks.json`: which hook runs on which event of a session.
- `evals/`: cases that give a session with the plugin one request and judge where it stops; each run is a call to a
  model, so they are no part of the checks.
- `.claude-plugin/`: the plugin's manifest, and the marketplace that this repository also is.

## Flows

- **A work**: `honsha work new` opens the file and the branch from the default branch, deletes the empty branch that
  it starts from and clears what merged works left; in the standard and planned lanes the edit gate holds every other file until the plan carries the person's approval; `honsha review` runs the
  checks and the scans and builds a pack, which the reviewers read; `honsha review record` records what they answered;
  `honsha work check` first drops what an earlier one wrote down, says what is missing, then runs the gates and
  writes down what they verified with the commit;
  `honsha work close` runs only on a message of the person's that came after the check passed on that commit, which
  the session's transcript alone tells from what the platform sends, as a prompt that the session scheduled for
  itself, the brief of a session that another started or the message of another session, or on one of theirs that
  another session relays, as the next flow says; it takes what the gates
  verified there, and runs them only where none ran, as after an assessment's record; it writes review and
  verification, and how long the development took, from the opening, or from a reopening, to when that commit became
  ready, commits, and where the profile names a host writes the pull request's text, the path of the work's
  file and its outcome, pushes the branch and prints the command that opens the pull request with that text, or
  gives it to one already open. The person merges.
- **Relaying the person's word**: the hook of a message records which transcript its session writes; `honsha relay`,
  run in the session where the person wrote, finds it by the id that the platform sets in the session's shell and
  prints `relayed-word <id> <path>`, the `uuid` of the line of their latest message and that transcript. That session
  puts the line in its message to another. There the hook notes the message while a word is awaited, as any other, and
  the commands that settle the notes read in its line that another session sent it, then read the transcript that it
  names, `scripts/lib/transcript.ts`: it is the person's word only where that transcript lies in a folder beside the
  folder of this session's own, and its line says that a person wrote the message, after the moment that it answers,
  and that the message names the work, `scripts/lib/project.ts`. What fails is dropped, and the close says why; a
  message that cannot be read yet stays noted, and the close says that too.
- **Bringing the default branch in**: `honsha work update`, on an open work with nothing uncommitted, fetches
  origin's default branch where the profile names a host and merges it into the work's branch, never by a rebase; it
  pushes nothing. A conflict in a topic's file of lessons, the project's or in the hub's repository the hub's, is
  mended by `mendTopic` in `scripts/lib/lessons.ts` where both sides only added lessons; every other conflict stops
  the merge in progress, with its files named. The work's base then moves, so its review runs again.
- **What a merged work leaves**: `honsha work clear`, run from another folder once the work's session is archived,
  brings the default branch to where the host has it and clears, for each work whose file and whole branch it holds,
  the worktree, the branch and origin's ref of it. The work's worktree is the one on its branch, or, where none is, the
  one alone on no branch at the branch's tip, where the default branch is not; the branch goes only after it. A
  worktree goes only where git would remove it without `--force`, by `scripts/lib/worktrees.ts`, which deletes its
  folder without following a link and then has git forget it.
- **An assessment**: `honsha assess` opens a quick work, runs gitleaks and OSV-Scanner on the whole project and builds
  a pack for each assessor; `honsha assess record` writes the reports from their answers and commits them.
- **The start of a session**: the start hook gives the session the first principles, the rules, the profile and what
  lessons and assessments say, and places the git hooks again where they are missing or old.

## Decisions

- No package at run time: Node.js runs the TypeScript itself, so installing the plugin from its repository is enough,
  and nothing has to be built or installed after it.
- `scripts/start.mjs` is plain JavaScript in an old syntax, so that a Node.js too old for the plugin says so once,
  instead of failing at every action of a session.
- The plugin is neutral: it names no technology, no model, no person's project and no machine. What crosses projects
  belongs to the hub, a folder of the person's beside the projects, which the plugin reads and from a project never
  writes.
- The steps that need no judgement are commands, and the commands that check a work take no option, so that nothing
  skips a review or accepts one that failed.
- The reviewers and the assessors read a pack that a command builds, not the session's account: the author of a change
  carries no verdict on it.
- The commands of `verify` run in `sh` on every system, so that a command written once reads alike on each machine.
- The guards are a safety net against mistakes; protection of the default branch on the host is the control.
