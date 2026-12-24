# Vision

## Key facts

- **What**: a Claude Code plugin that gives every repository the same good practice, from a person's request to a verified
  change.
- **Who**: a person who works on their repositories with Claude Code sessions, and the sessions themselves, which follow
  its skills and run its commands.
- **Main use**: a repository joins, with the modules that serve it; from then on each change is read by agents with a fresh
  context, passes the project's checks, and is merged by the person alone.

## What it does

- **The work of a change**: three lanes by how much a change can harm, a plan that the person approves, one file and one
  branch for each request, and the division of a request that is too large for one.
- **The review**: agents with no write access read the change round after round, until none finds a real problem.
- **The security**: secrets and known vulnerabilities looked for by scanners, and a second reader for what is sensitive.
- **The quality**: first principles for every session, two cards of practice, the project's checks, the coverage of what a
  change adds.
- **The dependencies**: how one is taken, updated or given up, and what a change does to all of them.
- **The guards**: what is the person's alone is refused to a session.
- **The lessons**: what a mistake taught, found again before the next change.
- **The upkeep**: from time to time, on request, a look at the whole: what is outdated, said twice, left open, or better
  made by a script.

A project takes these as modules, and turns off those that do not serve it.

## Non-goals

- Nothing that names a technology, a model, a person's project, a client or a machine: that belongs to the projects.
- Nothing that crosses projects, but for lessons that a person shares, or that runs with no session.
- Installing the tools that it uses: `honsha doctor` says what is missing and how to install it.
- Merging, or opening a pull request by itself.
- Being a boundary: its guards stop mistakes, and the host's protection of the default branch is the control.
