---
name: join
description: Makes a repository join the Honsha workflow - its profile, its project documents and the pre-push guard, as the change of its first work. When the person asks for it, in words or with /honsha:join, in a repository that holds no honsha.json - never on your own initiative.
---

# A repository joins

Until a repository holds a `honsha.json` the plugin does nothing in it. Joining is the repository's first work: a
command writes the profile and the documents, you fill them in with the person, and they merge it. From then on every
session here starts with the workflow.

1. Look at where you are. The repository has a commit, its branch is the one that the person merges into, and nothing
   is uncommitted: otherwise stop, and tell the person what is in the way. Where the repository's own instructions, a
   `CLAUDE.md` for instance, describe another way of working, tell them too: two ways cannot both hold, and which one
   goes is theirs to decide.
2. Run `honsha init`. It writes `honsha.json` with what it could detect, the documents of `docs/project/` as
   templates and the pre-push guard, and says what comes next.
3. Put the profile to the person in one message. Show what was detected, the default branch, the host and the packs,
   for their yes. The packs are those of the machine's hub that the repository shows: where the command said that it
   looked for none, say so, and the packs are the person's to name. Ask what nothing detects, each with the answer
   that you recommend: the language of the project's documents (`language`), the commands that check the project
   (`verify`), whether anyone can read the repository (`public`), and the paths that are always read for security
   (`sensitivePaths`). Where the project's tests can write a coverage report in LCOV, ask whether a work's added
   lines are held to it (`coverageReport`, written by a command of `verify` and ignored by git, and
   `coverageMinimum`). Run `honsha doctor` too, and say in the same message what it calls old: what a pack of the
   project asks of the repository as it is. Each is a work of its own, after this one, and `honsha doctor` names it
   until it is done.
4. Open the work as the command said. In it, write their answers in the profile and fill `docs/project/` in from the
   code, in the profile's language: what is so today. A goal or a decision that you do not know you ask for, or you
   write that none is recorded: you invent none.
5. Finish as any work: follow the skill `honsha:work` from "Finish, and stop". The close says what comes after the
   person's merge, which is the project's first assessment.
