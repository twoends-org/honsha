---
name: join
description: Makes a repository join Honsha - its profile, the modules that it takes, its project documents and the plugin's git hooks. When the person asks for it, in words or with /honsha:join, in a repository that holds no honsha.json - never on your own initiative.
---

# A repository joins

Until a repository holds a `honsha.json` the plugin does nothing in it. To join, a command writes the profile and the
documents, and you fill them in with the person.

1. Look at where you are. Where the repository's own instructions, a `CLAUDE.md` for instance, or the notes that Claude
   Code keeps for this folder outside it, describe another way of working, say so: two ways cannot both hold, and which
   one goes is the person's to decide. A module can stay off where the repository keeps its own way for what it does.
   Run `node --version` here: the plugin needs Node.js 26 or later as the `node` that the PATH gives in this folder, on
   every machine that works on the repository. Where it is older, or the repository holds its shells to an older one for
   its own code, tell them that after the join every edit here is refused until that `node` is newer.
2. Put the modules to the person, as `honsha modules` says them: what each one
   brings and what the project is like without it, with the ones that you would leave off and why. Say above all what
   `flow` and `guards` bring: every change is made in a work, on a branch that they merge, and a session never touches the
   default branch. Go on at their yes.
3. Run `honsha init`, with `--without <module>,<module>` for the modules that they leave out, and do what it prints. Of
   these, `review` and `security` stay on until the profile is merged, since what a project joins with is always read: say
   so to whoever leaves one out. Where it refuses the repository as it stands, stop and tell the person what
   is in the way. Where it says that git looks for the hooks elsewhere (`core.hooksPath`) and git tracks that folder in
   this repository, make the copies that the person chooses as a part of this change; where the folder is outside the
   repository, or git does not track it, the copies are theirs to make by hand: name the files that `honsha init` gave.
4. Put the profile to the person, in one message unless their own instructions say otherwise. Show what was detected, the
   default branch and the host, for their yes. Ask what nothing detects, each with the answer that you recommend, and only
   for the modules that stay on:
   - the language of the project's documents (`language`), and whether anyone can read the repository (`public`);
   - the commands that check the project (`verify`), which run in `sh` on every machine, Windows included. Without one no
     change can be checked. They hold the types, the lint, what is never used, the format and the tests, as far as the
     language has them: where the project has no tests yet, ask for what it has;
   - where its tests can write a coverage report in LCOV, whether the lines that a change adds are held to it
     (`coverageReport`, written by a command of `verify` and ignored by git, and `coverageMinimum`);
   - the paths that are always read for security (`sensitivePaths`);
   - the commands that list what can be updated (`outdated`).

   Say too that the project can have a model and an effort of its own to plan, to write the code and to review
   (`activities`), and show what `honsha levels` says: the defaults stand where they ask for nothing else.

5. Begin the change as `honsha init` said. With `flow` on it is a work of the standard lane at least, since the profile,
   whose commands the checks run, is read for security: the quick lane has no review. In it, write their answers in the
   profile, and fill `docs/project/` in from the code, in the profile's language: what is so today. A goal or a decision
   that you do not know you ask for, or you write that none is recorded: you invent none.
6. Where `provider` names a host that the plugin has a module for, as `github`, run `honsha host`. Show the person what
   differs, what each one changes for them, and the line that it prints: they run it in a terminal of theirs, now or
   later, and you never do. A setting is changed by whoever administers the repository, and some are shown to them
   alone: where the account that you work as does not, the line is to be run with the one that does, and the person then goes
   back to yours. Say by name the warnings of vulnerable dependencies where they are off: until they are on, nothing there
   tells of a vulnerability that is found later. Go on without waiting for it. Where they say that they ran it, run `honsha host` again and
   say what is left.
7. Run `honsha doctor`, which also places the git hooks where one is missing. Tell the person in one message each line that
   is neither `ok` nor `off`, with what it asks of them: a tool that is missing, with the doctor's words on how to install
   it; what the host does not tell, which only they can look at there; a pipeline that is missing, or not known to run the
   checks, which is a change of its own after this one. The lines on the standard of a project, which `docs/standard.md` of
   the plugin explains, nothing asks for: propose which to meet, now or in a change of its own, and which to give up, and
   write each that they give up, with their reason, under `pointsOff` in the profile. Leave these: a setting of the host that differs, which they saw
   already; an assessment or a review of the upkeep that is missing, since a project that has just joined has nothing to
   look back at yet.
8. Finish as any change of the project. With `flow` on, that is the skill `honsha:work` from "Have it reviewed". With it off: commit, `honsha review ask`, `honsha review`, and then what each prints.
