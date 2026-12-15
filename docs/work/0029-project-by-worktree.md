# 0029 Judge a folder by the repository or worktree that holds it

- Lane: planned
- Status: closed
- Branch: work/0029-project-by-worktree
- Backlog: 0072
- Opened: 2026-12-15
- Closed: 2026-12-15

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
  a profile beyond its top: the edit guard, the shell guard as the fourth point says, the hooks of the start, of a
  message and of an agent's end, `honsha verify`, `honsha doctor`, the commands that go through `projectAt`, and the
  check of `honsha hub` that the hub lies in no project.
- The error of `projectAt` and of `honsha verify`, and the line of `honsha doctor`, that say that no profile was
  found, say where it was looked for: at or above the folder, up to the top of the repository or worktree that holds
  it. What they tell the session to do (`honsha init`) does not change.
- By the person's decision after round 1, on the security reviewer's weak point 3 of that round: where the repository
  or worktree of the session's folder holds no profile, the shell guard stands on the profile of the main folder of
  the repository that it shares, where that one holds one, since branches, remotes, configuration and git's own folder
  are the repository's and no worktree's alone; so does the refusal of an input that a guard cannot read. The shell
  guard judges by the branch of the session's own folder, in a worktree that holds a profile too.
- `docs/project/architecture.md` (the main path) and the README's first paragraph say where the plugin acts, and the
  README's shell guard where it stands.
- Tests: `scripts/lib/paths.test.ts`, new, for `findProjectRoot`; in `scripts/hook-edit.test.ts`, the hub's case, a
  worktree of another branch inside a project's folder, and a repository nested in one; in
  `scripts/hook-shell.test.ts`, the shell guard in such a worktree and in such a repository; `scripts/lib/hook.test.ts`,
  new, for the function that finds the profile that the shell guard stands on.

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
7. In a worktree of a branch without a profile, which shares the repository of a project whose main folder holds one,
   the shell guard refuses what it refuses in that main folder, judged by the worktree's own branch, and so does an
   input that it cannot read; in a repository nested in a project's folder, which holds no profile, it refuses
   nothing.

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
6. After round 1, by the person's decision: tests first in `scripts/hook-shell.test.ts` for criterion 7; then one
   function in `scripts/lib/hook.ts`, which the shell hook and `unreadRefusal` use: the project that `findProjectRoot`
   finds, or else the folder that holds the repository's common folder of git (`git rev-parse --git-common-dir`),
   where that folder is named `.git` and its parent holds a profile. No path is compared: the folder is only asked for
   the profile. The shell hook asks git for the branch in the session's folder. The README's shell guard says it.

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

Approved: "Yes, I approve the plan" (2026-12-15, relayed from the hub's session); step 6 and criterion 7, after
round 1: "Yes, widen it" (2026-12-15, relayed from the hub's session)

## Outcome

### What changed

`findProjectRoot` stops its climb at the first folder that holds a `.git`, the top of the repository or worktree that
holds the folder, and finds no project where that top holds no `honsha.json`. So the edit guard lets through an edit
of a file in a worktree of a branch without a profile that lies in a project's folder, as the hub's `.backlog`, and in
a repository nested in a project's folder; the other hooks and the commands find no project there either. A worktree
with its own profile is judged by itself, and git's own folder stays refused, as before: the edit guard judges a file
under a folder `.git` from the folder that holds the first one, so that a `.git` made inside git's own folder opens
nothing, and it takes the file's path with its `..` resolved.

By the person's decision after round 1, the shell guard, and a guard that cannot read its input, stand in a worktree
without a profile on the profile of the main folder of the repository that it shares (`guardedRoot` in
`scripts/lib/hook.ts`), and the shell guard judges by the branch of the session's own folder, which it asks of git
from the root, so that a folder that is gone gives no branch rather than an error that lets the line through. In a
repository nested in a project's folder they refuse nothing.

Where no profile is found, `projectAt`, `honsha verify` (which now goes through `projectAt`) and `honsha doctor` say
that they looked up to the top of the repository or worktree, in one phrase, `noProfileAt`, beside `findProjectRoot`.
The README and `architecture.md` say where the plugin acts, and where the shell guard stands.

### Deviations

- `scripts/commands/verify.ts` finds the project through `projectAt` instead of repeating its two lines, so that its
  message is the one of `projectAt`; the plan named only the message.

### Left over

- The Project line of the hub's entry 0009, which says honsha-hub because of the old judgement, is the hub's to
  correct once this work is merged and installed.

### Review

- Round 1, on 9c641d3: reviewer fail (1 medium, 1 low); security-reviewer pass
- Round 2, on 7a3891f: reviewer fail (1 medium, 1 low); security-reviewer pass
- Round 3, on c07fd06: reviewer pass (1 low); security-reviewer pass

What the last round left open, in the reviewers' words:

**reviewer**, findings:

> 1. [low] scripts/lib/hook.ts:36 — When the session's folder is gone and lies inside a worktree without a profile (for example `.backlog/sub`), `findProjectRoot` stops at the worktree's `.git` and gives null. `existsSync(folder)` then ends the search with null as well. So that folder gets no guard, while the worktree's own folder is guarded by the main folder's profile. Asking git from the nearest folder that still exists would keep the guard. The lines that can still do harm from a gone folder are the ones that `cd` or `git -C` elsewhere, which round 2's weak point 1 already counts, so this weighs little. No test covers this case. `scripts/lib/hook.test.ts:40-41` tests only a project folder and a nested repository.

**security-reviewer**: what it left open is not written here, since anyone can read this repository (`public` in `honsha.json`). Its report is on the machine that made the review, in the plugin's folder inside git's own.

### Verification

- `pnpm check`: passed
- `mkdir -p coverage && node --test --experimental-test-coverage --test-reporter=dot --test-reporter-destination=stdout --test-reporter=lcov --test-reporter-destination=coverage/lcov.info`: passed
- gitleaks: no secret in the work's commits
- coverage: the tests run 100% of the 79 lines that the change adds and the coverage report counts, and the profile asks for 90%
- changed since the plan was approved, in commit 32817cd: Scope, Acceptance criteria, Plan

Verified on commit c07fd06 by `honsha work check`, and closed on 2026-12-15 by `honsha work close`.
