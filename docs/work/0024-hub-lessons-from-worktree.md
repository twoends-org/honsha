# 0024 Let honsha lesson add hub write from a worktree of the hub

- Lane: planned
- Status: closed
- Branch: work/0024-hub-lessons-from-worktree
- Backlog: 0070
- Opened: 2026-12-14
- Closed: 2026-12-14

## Intent

> Let `honsha lesson add hub` write from a worktree of the hub. A work of the hub refused to write its lessons with
> it, from a worktree: it writes only where the repository's root is the folder that the machine names as its hub,
> and the hub's main folder had another work open, so the lessons were written by hand in the command's form. A work
> of the hub is done in a worktree whenever the main folder has another one already: an ordinary use meets it.
>
> The rule stays: `honsha lesson add hub` writes only in the hub's repository and only with an open work; no command
> run from another project writes in the hub. A worktree of the hub is the same repository: the rule does not change,
> only how the plugin recognises the hub.

## Scope

In:

- How `honsha lesson add hub` recognises the hub: by the repository of git and the place in it, and no longer by the
  folder alone, so that every worktree of the hub's repository is the hub.
- Where it writes: `lessons/` of the folder where the work is open, and where it reads the topics that it names when
  a topic is new.
- Its tests.

Out:

- Where every project reads the hub's lessons (the start context, `honsha lesson find`, `honsha work new`,
  `honsha work check`, `honsha doctor`): from the folder that the machine names, as before.
- The refusal's words, the README and `docs/project/`: a worktree is the same repository, so what they say stays true.
- The evals: no text that a session reads changes.

## Acceptance criteria

1. In a worktree of the hub with an open work, `honsha lesson add hub <topic>` writes `lessons/<topic>.md` in that
   worktree, under the work's name, and writes nothing in the hub's main folder.
2. The same holds the other way round, where the machine names a worktree of the hub and the work is open in its main
   folder, and where the machine names the hub through a link.
3. Run from another project, from a separate clone of the hub, or from another folder of the same git repository as
   the hub, it refuses as today and writes nothing.
4. With no open work, or with a closed one, it refuses as today.
5. `honsha verify` passes.

## Plan

Steps:

1. Tests first, in `scripts/commands/lesson.test.ts`, for each criterion, and see those of criteria 1 and 2 fail on the
   refusal that the change removes.
2. In `scripts/lib/hub.ts`, a function that says whether a folder is the hub's: the same common folder of git as the
   hub's (`git rev-parse --git-common-dir`, compared by where the two paths lead) and the same place inside the
   repository (`git rev-parse --show-prefix`).
3. In `scripts/commands/lesson.ts`, `writtenIn` takes that function in place of the comparison of the two folders,
   and gives `lessons/` of the work's own folder; the topics that a new one is compared with are read where the lesson
   is written.
4. `honsha verify`, then the review rounds.

Assumptions: the folder that the machine names is a repository of git where a hub's lesson can be written, since such
a lesson needs an open work; a folder that is no repository, or that git cannot read, is not the hub's, as one that is
not there is not.

What could go wrong: git gives the common folder from the main folder as a path relative to it, and from a worktree
as a whole one, so both are resolved from their folder before they are compared; a link or a short name of Windows
leads to the same folder by another path, so the paths are compared where they lead, as today. A project in another
folder of the same repository as the hub would share its common folder: the place inside the repository keeps it out.

Security: the change widens where the hub's lessons can be written, from one folder to every worktree of the hub's
repository. A session that works on another project has another common folder of git, or another place in it, and is
refused as before; the folder that the machine names is written by `honsha hub` alone, on the person's word.

Considered and set aside:

- A worktree known by its path, inside the hub's folder: a worktree can be anywhere, and a folder inside the hub may
  be something else.
- The hub's `git worktree list`: more to read and to parse, for the same answer.
- Reading the hub's lessons, inside the hub, from the work's own folder too: the person chose to leave the reading as
  it is.

Approved: Yes, like this.

## Outcome

### What changed

- `honsha lesson add hub` knows the hub by the folder of git that its worktrees share and by its place in the
  repository (`isOfHub` in `scripts/lib/hub.ts`): it writes from the hub's main folder and from every worktree of the
  hub's repository, wherever it lies, and refuses as before a separate clone of the hub, another project, another
  folder of the repository that holds the hub, and a machine whose hub is gone.
- The lesson is written in `lessons/` of the folder where the work is open, never in another worktree's, and a new
  topic is compared with the topics of that folder.
- Every project reads the hub's lessons as before, from the folder that the machine names.

### Deviations

none

### Left over

nothing

### Review

- Round 1, on 64ed5ec: reviewer pass; security-reviewer pass

What the last round left open, in the reviewers' words:

**security-reviewer**: what it left open is not written here, since anyone can read this repository (`public` in `honsha.json`). Its report is on the machine that made the review, in the plugin's folder inside git's own.

### Verification

- `pnpm check`: passed
- `mkdir -p coverage && node --test --experimental-test-coverage --test-reporter=dot --test-reporter-destination=stdout --test-reporter=lcov --test-reporter-destination=coverage/lcov.info`: passed
- gitleaks: no secret in the work's commits
- coverage: the tests run 100% of the 36 lines that the change adds and the coverage report counts, and the profile asks for 90%

Verified on commit bb1cd52 by `honsha work check`, and closed on 2026-12-14 by `honsha work close`.
