# 0029 Judge a folder by the repository or worktree that holds it

- Lane: planned
- Status: open
- Branch: work/0029-project-by-worktree
- Backlog: 0072
- Opened: 2026-12-15

## Intent

> Entry 0072 of the hub's backlog, which the person chose on 2026-12-15: "Seen on 2026-12-14 in the hub: the edit
> guard refused an edit of an entry in the hub's .backlog/backlog/, a worktree of the branch backlog, since it looks
> for honsha.json by climbing from the file's folder and finds the hub's main folder, on main with no work open. The
> hub's README says to edit an entry there with the editing tool and to save it with backlog save. Let the guard judge
> a file by the repository or worktree that holds it, which in .backlog holds no honsha.json; or, where that is not
> right, say in the hub how an entry is edited. Met while recording the form of entry 0009, whose Project line still
> says honsha-hub because of it."

## Scope

In:

- `findProjectRoot` in `scripts/lib/paths.ts` climbs from the folder as today, and stops at the top of the repository
  or worktree that holds it: the first folder that holds a `.git`, a folder or a file. Where that folder holds no
  `honsha.json`, it gives null; a folder that holds both is the project, as today.
- So everything that finds the project through it judges by the repository or worktree that holds the folder, not by
  a profile beyond its top: the edit guard, the shell guard, the hooks of the start, of a message and of an agent's
  end, `honsha verify`, `honsha doctor`, the commands that go through `projectAt`, and the check of `honsha hub` that
  the hub lies in no project.
- The error of `projectAt` and of `honsha verify`, and the line of `honsha doctor`, that say that no profile was
  found, say where it was looked for: at or above the folder, up to the top of the repository or worktree that holds
  it. What they tell the session to do (`honsha init`) does not change.
- `docs/project/architecture.md` (the main path) and the README's first paragraph say where the plugin acts.
- Tests: `scripts/lib/paths.test.ts`, new, for `findProjectRoot`; in `scripts/hook-edit.test.ts`, the hub's case, a
  worktree of another branch inside a project's folder, and a repository nested in one.

Out:

- The hub: its README, its `.backlog` and the Project line of its entry 0009, which are the hub's to correct.
- Whether a `.git` is one that git would take: any `.git` counts. A `.git` that a shell command writes inside a
  project makes the plugin stand aside below it; the guards are a safety net and no boundary, and what a shell command
  writes gets past the edit gate anyway (`architecture.md`, Trust).
- A profile in a folder below the top of a repository, which is found as today.
- The git hooks, which already judge by the top of the repository or worktree (`git rev-parse --show-toplevel`).
- The rest of the edit guard: the refusal of git's own folder, and how a work's branch and plan open the project.

## Acceptance criteria

1. An edit of a file in a worktree of another branch that lies inside a project's folder and holds no `honsha.json`,
   as the hub's `.backlog` does, goes on, though the project's main folder is on its default branch with no work open.
2. An edit of a file in a repository nested in a project's folder, which holds no `honsha.json`, goes on.
3. A worktree that holds its own `honsha.json` is judged by itself, as today, and a file of the project's own `.git`
   folder is still refused.
4. In a folder that lies in no repository, the nearest `honsha.json` at or above it is found, as today.
5. Where no profile is found, `honsha verify`, `honsha doctor` and the commands that go through `projectAt` say that
   they looked at or above the folder, up to the top of the repository or worktree that holds it.
6. `honsha verify` passes.

## Plan

1. Tests first, seen to fail for the reason that the change removes: `scripts/lib/paths.test.ts` for
   `findProjectRoot` (a folder of a project; a worktree inside a project's folder that holds no profile; a nested
   repository; a worktree with a profile of its own; a folder inside git's own folder, which stays the project's; a
   folder that does not exist yet below a worktree, as a Write can name; a folder in no repository); in
   `scripts/hook-edit.test.ts`, criteria 1 to 3, the worktree made from a branch whose commit holds no profile.
2. `findProjectRoot`: at each folder, the profile first, then a `.git`, which ends the climb with null; its comment
   says so. One `existsSync` more for each folder climbed, and no process.
3. The three messages of criterion 5 say where the profile was looked for, from one phrase in `paths.ts` beside
   `findProjectRoot`, so that the words follow the rule; their tests in `doctor.test.ts` and `work.test.ts`.
4. `docs/project/architecture.md` and the README.
5. `honsha verify`, a lesson if the work teaches one, then the review. The evals do not run: nothing that tells a
   session what to do next changes.

It assumes that git's own search for a repository stops at the first `.git` too (a worktree's and a submodule's are
files, a repository's is a folder), and that the profile lies at the top of the repository, as the README says and
`honsha init` places it.

What could go wrong:

- A `.git` that is no repository, a file written by hand, makes the plugin stand aside below it, though git would take
  the folder for the project's: Scope, Out, says why that is left.
- A project that has a repository of another inside its folder, a clone that `.gitignore` leaves out for instance, no
  longer has its edits there held until the plan is approved: they belong to no change of the project's.
- On Windows, a folder's name may differ in case or in its short 8.3 form from git's: the climb compares no paths,
  and only asks the file system whether `honsha.json` and `.git` are there.

Considered and set aside:

- Asking git for the top (`git rev-parse --show-toplevel`): a process at every call of every hook, a folder that has
  to exist (a Write may name a new one), and a path in git's form, which on Windows need not match Node's (lesson
  `windows`, 0026).
- Reading the `.git` file's form, to count only one that git would take: a check for a file that no ordinary use
  writes.
- Correcting the edit guard alone: the shell guard and the commands run in such a worktree would still act on the
  main folder's branch, and the plugin would have two ideas of where a project is.
- Saying in the hub how an entry is edited, the entry's other way: the guard's judgement is what is wrong.

Approved: "Yes, I approve the plan" (2026-12-15, relayed from the hub's session)

## Outcome

### What changed

`findProjectRoot` stops its climb at the first folder that holds a `.git`, the top of the repository or worktree that
holds the folder, and finds no project where that top holds no `honsha.json`. So the edit guard lets through an edit
of a file in a worktree of a branch without a profile that lies in a project's folder, as the hub's `.backlog`, and in
a repository nested in a project's folder; so do the shell guard and the other hooks, and the commands find no project
there. A worktree with its own profile is judged by itself, and git's own folder stays refused, as before: the edit
guard judges a file under a folder `.git` from the folder that holds the first one, so that a `.git` made inside git's
own folder opens nothing, and it takes the file's path with its `..` resolved. Where no
profile is found, `projectAt`, `honsha verify` (which now goes through `projectAt`) and `honsha doctor` say that they
looked up to the top of the repository or worktree, in one phrase, `noProfileAt`, beside `findProjectRoot`. The README
and `architecture.md` say where the plugin acts.

### Deviations

- `scripts/commands/verify.ts` finds the project through `projectAt` instead of repeating its two lines, so that its
  message is the one of `projectAt`; the plan named only the message.

### Left over

- The Project line of the hub's entry 0009, which says honsha-hub because of the old judgement, is the hub's to
  correct once this work is merged and installed.

### Review

<written by `honsha work close`>

### Verification

<written by `honsha work close`>
