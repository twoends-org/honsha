# Vision

## Key facts

- **What**: a Claude Code plugin that gives every repository the same way of working, from a person's request to a
  verified change that they merge.
- **Who**: a person who works on their repositories with Claude Code sessions, and the sessions themselves, which
  follow its skills and run its commands.
- **Main use**: a repository joins; from then on each request is one work, with its file and its branch, taken through
  a lane, reviewed with a fresh context where the lane asks for it, and closed on the person's word.

## What it does

- **The start of a session**: a small context with the first principles, the rules, the profile, and what lessons and
  assessments say.
- **The workflow**: three lanes, three stops for the person (the lane, the plan, the close), one file and one branch
  for each work.
- **The reviews and the assessments**: agents with a fresh context and no write access read a pack that a command
  builds; gitleaks and OSV-Scanner scan the work and the project.
- **The guards**: the edit gate, the shell guard and three git hooks, which stop the session's mistakes.
- **The lessons**: what a work paid to learn, in a fixed form, kept by the project, by the machine or by the hub.
- **The practice**: the first principles, two cards and an index of when to consider what, printed on request.

## Non-goals

- Nothing that names a technology, a model, a person's project, a client or a machine: that belongs to the projects
  and to the hub.
- Nothing that crosses projects or runs on a schedule without a session: that belongs to the hub.
- Installing the tools that it uses: `honsha doctor` says what is missing and how to install it.
- Merging, or opening a pull request by itself: the close pushes the branch and says how the change is proposed.
- Being a boundary: its guards stop mistakes, and the host's protection of the default branch is the control.
