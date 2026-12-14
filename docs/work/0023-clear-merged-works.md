# 0023 Clear what a merged work leaves on the machine

- Lane: planned
- Status: closed
- Branch: work/0023-clear-merged-works
- Backlog: 0067
- Opened: 2026-12-14
- Closed: 2026-12-14

## Intent

> Met in use on 2026-12-13: the person asked whether everything the works had left was cleaned, and it was not. There
> were ten worktrees, 111 MB in all, eighteen local branches of works already merged, an empty worktree folder, three
> sessions of merged works, and on GitHub twenty-four merged branches. All were cleared by hand that day, and GitHub
> now deletes a merged branch by itself: the local side is what is left to see to. The form is decided when the entry
> is opened.

> The form, decided on 2026-12-14. The person first chose that `honsha work new` clears what merged works left, then
> reconsidered: with that alone a work is never really complete until another one starts, and a process listening to
> the pull requests, which clears when one is merged, would be better. The sessions that open worktrees will, in
> theory, always be started by the hub's session. The form agreed: a command, `honsha work clear`, which clears what
> merged works left in the project; the hub's session runs it when it learns that a work was merged, once the work's
> session is archived, so that the work is complete at the merge; and `honsha work new` removes at once the empty
> branch that it starts from, and runs the same clearing, as a net for works that the hub did not start.

## Scope

In:

- `honsha work clear`, a new command: it brings the default branch to where the host has it, as `honsha work new`
  does, and clears what merged works left in the project: the worktree that has a merged work's branch taken out,
  that branch, and origin's ref of it. It prints a line for each thing cleared or left, with the reason, and one line
  where there is nothing to clear. It takes no argument, and runs from any folder of the project.
- `honsha work new`: once the work is opened, it deletes the branch that the work started from, where that held
  nothing of its own and has no upstream, as a new worktree's does; then it runs the same clearing as
  `honsha work clear`. What fails while clearing never stops the work from being opened.
- A merged work is one whose branch `work/<name>` the default branch holds whole (its tip is in the default branch's
  history, so that nothing of it is lost) and whose file `docs/work/<name>.md` the default branch holds (so that a
  work just opened at the default branch's commit is no merged one).
- A worktree is removed only where git itself would remove it without `--force`: not locked, no submodule, nothing
  uncommitted or untracked; where it is the worktree that git registers at that place, of this repository and on that
  branch; and where it holds no other worktree, the folder that runs the command included. Its folder is removed by
  Node.js, which follows no link, and git then forgets it: Git for Windows's `git worktree remove` follows a junction
  out of the worktree and deletes the files that it finds there.
- `scripts/lib/worktrees.ts`, new: the worktrees as git lists them, read with NUL, and the removal of one.
- Tests, the README, `docs/project/architecture.md` and `conventions.md`, and a lesson of the project on
  `git worktree remove`.
- `scripts/commands/scans.ts`: the copy of the project that the scan of the dependencies makes as they were at the
  work's base is removed by the same rule, its folder by Node.js and then forgotten by git. Round 1's finding 1 found
  that the copy was still removed by `git worktree remove --force` on a folder that is there; the person extended the
  scope to it on 2026-12-14: "yes, extend it".

Out:

- What the hub's session does at a merge, archiving the work's session and running `honsha work clear`: a change of
  the hub's, not of the plugin.
- The sessions of the platform: archiving them is the platform's. Tried on 2026-12-14: archiving a session whose
  worktree is on a work's branch leaves its folder, its record in git and both branches, and only takes HEAD off the
  branch.
- The worktree of the session that runs the command: a folder that a running program stands in cannot be removed on
  Windows, and is never removed elsewhere.
- A folder that git no longer registers, as one left by a removal by hand: nothing says that it was a worktree.
- A worktree on no branch or on a branch that is no work's, and any branch that is no work's but the one that a work
  starts from.
- A branch whose work the default branch holds by a squash or a rebase: its own commits are not in the default
  branch, so it is named as left, with the count of the commits that the default branch lacks, and not cleared.
- The host: nothing there is touched, and nothing is fetched beyond the default branch, as `honsha work new` fetches.
- What `honsha work close` prints, the skill and `honsha doctor`: unchanged.

## Acceptance criteria

1. After a work is merged into the default branch on the host, by a merge commit, `honsha work clear` brings the
   default branch to the host's and deletes the work's local branch and origin's ref of it, with a line for each.
2. The worktree that has a merged work's branch taken out is removed, its folder and git's record of it, where it is
   not locked, holds no submodule and nothing uncommitted or untracked; a line names it.
3. A merged work's worktree that is locked, holds a submodule or holds anything uncommitted or untracked stays, with
   its branch, and a line names it with the reason; so does one that holds another worktree or the folder that runs
   the command. The main folder on a merged work's branch is named, never touched.
4. Removing a worktree deletes nothing outside its folder: a link inside it to a folder outside, a junction on
   Windows, leaves that folder's files as they were.
5. A work's branch that is not merged is not touched: one whose file the default branch lacks says nothing; one whose
   file the default branch holds and whose commits it lacks is named, with their count.
6. Where there is nothing to clear, `honsha work clear` says so in one line, and changes nothing.
7. `honsha work new` deletes the branch that the work started from, with a line, where it held nothing of its own and
   has no upstream; one with an upstream stays. It then clears as `honsha work clear` does, and nothing that fails
   while clearing stops the work from being opened: it is a line `left`, with the reason.
8. `honsha verify` passes, and the README and `docs/project/architecture.md` say what both commands do.

## Plan

Steps:

1. A refactor in a commit of its own, with no change of behaviour: `scripts/lib/worktrees.ts` reads
   `git worktree list --porcelain -z` into each worktree's folder, branch, lock and whether it is the main one;
   `folderOf` in `scripts/commands/work.ts` reads its answer from there.
2. The tests first, seen failing for the reason that the change removes: in `scripts/commands/work.test.ts` for the
   criteria 1 to 3 and 5 to 7, with works merged by `git merge --no-ff` into the default branch of a bare repository
   that stands for the host, in a git of the tests' own; in `scripts/lib/worktrees.test.ts` for the removal and the
   criterion 4, with a link to a folder outside (`symlinkSync` with the type `junction`, which Windows makes without
   rights and Linux takes as a link to a folder).
3. `removeWorktree` in `scripts/lib/worktrees.ts` gives null where it removed the worktree, or the reason why it did
   not. It checks, in this order: the folder is there (where it is not, git only forgets it); git, asked in the
   folder, names that folder as its top, this repository's common folder, and the branch expected; it holds no other
   worktree and not the folder that runs the command; it is not locked; it holds no submodule, as git checks it (a
   `modules` folder in its own folder of git, or a submodule taken out); git's status there, with
   `--ignore-submodules=none`, prints nothing. Then `rmSync` with `recursive`, and `git worktree remove` on the
   folder that is gone, which forgets it alone. Paths are compared by `realpathSync.native`, so that a case, a short
   name or a link in the path does not make one folder two.
4. In `scripts/commands/work.ts`, `clearMerged`: the files of `docs/work/` that the default branch holds (`ls-tree`
   with NUL); the refs `refs/heads/work/*` and `refs/remotes/origin/work/*` that the default branch holds
   (`for-each-ref --merged`), and the local ones that it does not, for the line of criterion 5; for each merged
   branch, its worktree by `removeWorktree`, then the branch by `git branch -D` once the plugin's checks passed, since
   `-d` reads HEAD, which is any branch where `honsha work clear` runs; origin's refs by `git update-ref -d` with the
   value that was read. Every git call there is one whose failure is a line `left`, and so is a folder that cannot be
   removed. `workClear` is `catchUp` and `clearMerged`; `workNew`, after the switch, deletes the branch that it
   started from by `git branch -d`, where it held nothing of its own and `%(upstream)` names nothing, then runs
   `clearMerged`. `scripts/cli.ts` gives `work clear`, which takes nothing more.
5. The README's table and a paragraph after the one on the default branch; the flows in
   `docs/project/architecture.md`, and in `conventions.md` that a worktree is removed only by
   `scripts/lib/worktrees.ts`; a lesson of the project, `git`, on Git for Windows's `git worktree remove` and a
   junction.
6. `honsha verify`; the evals once, `pnpm evals --runs 1 --ablation none`, since what `honsha work new` prints, which a
   session reads, changes; then the review.

What it assumes:

- The host merges a work with a merge commit, as it does here: a squash leaves the branch, named.
- Node.js's `rmSync` follows no link: tried on Windows with Node.js 26, where a junction's folder outside kept its
  files, while `git worktree remove` deleted them.
- `git worktree remove` on a folder that is gone forgets the worktree and deletes nothing: tried with git 2.53.
- A session that is archived stops its process, so that its folder is free: the hub's session archives the work's
  session before it runs `honsha work clear`.

What could go wrong:

- A session that still stands in a merged work's worktree loses its folder, where `honsha work new` runs in another
  folder meanwhile: all that the folder held of the work is in the default branch, or it holds a change and stays. On
  Windows a folder that a running program holds cannot be removed whole: the line says so, and git keeps its record.
- Deleting a folder whole is the one step that loses data where it is wrong: it runs only on the checks of step 3,
  and on a folder that git registers as the worktree of a merged work.
- `git branch -D` deletes whatever the branch holds: it runs only on a branch whose tip the default branch holds, read
  in the same run, and git refuses it on a branch that a worktree has taken out.
- Two clearings at once: the second finds the worktree gone, and says so in a line.

Considered and set aside:

- `honsha work new` alone: the person found that a work is then complete only when another starts.
- A process of the plugin that listens to the host: the plugin runs nothing outside a session, and a process on a
  server cannot remove a folder of this machine; the hub's session is the one that learns of a merge.
- The platform's archiving of sessions, with its setting that archives at a merge: tried, it leaves a work's worktree
  and branches where they are.
- `honsha doctor` naming what is left: it clears nothing.
- Letting `git worktree remove` delete the folder: on Windows it follows a junction out of the worktree.
- `cmd /c rmdir /s /q`, as the machine's lesson does by hand: a program of Windows alone, where `rmSync` does the same
  on every system.
- Worktrees on no branch, and folders that git no longer registers: nothing says that they are a work's.
- `git fetch --prune` for all of origin's refs: it fetches every branch; deleting the refs of the works cleared is
  enough.

Approved: yes, I approve.

## Outcome

### What changed

- `honsha work clear`, new, brings the default branch to where the host has it and clears what merged works left:
  the worktree that has a merged work's branch taken out, that branch, and origin's ref of it, with a line for each
  thing cleared or left and the reason, or one line where there is nothing to clear.
- `honsha work new` deletes the branch that it starts from, where that held nothing of its own and follows no other,
  then clears as `honsha work clear` does; nothing that fails there stops the work from being opened.
- `scripts/lib/worktrees.ts`, new: the worktrees as git lists them, read with NUL, and `removeWorktree`, which removes
  one where git would without `--force`, deleting its folder with Node.js, which follows no link, before git forgets
  it. The scan's copy of the project before the work is deleted by the same function.
- The README, `docs/project/architecture.md` and `conventions.md` say so, and a lesson of the project, `git`, says
  that Git for Windows's `git worktree remove` follows a junction out of the worktree.
- The evals ran once for each case, `pnpm evals --runs 1 --ablation none`: five of five passed.

### Deviations

- The scope took in `scripts/commands/scans.ts` after round 1's finding 1, by the person's decision written there.
- Step 3 of the plan was reworded after its approval so that no code is cut at a line's end; it says the same.

### Left over

- What the hub's session does at a merge, archiving the work's session and then running `honsha work clear` from
  another folder, is the half of the agreed form that belongs to the hub: until it is there, what a merged work left
  goes at the next `honsha work new`, or when someone runs `honsha work clear`.
- No test runs the line that says that git could not read the default branch, the works' refs or the worktrees, nor
  a folder whose real path cannot be read: both are failures of git or of the file system, which no test makes.

### Review

- Round 1, on f9f96a5: reviewer fail (1 medium, 2 low); security-reviewer pass
- Round 2, on df05d25: reviewer pass (2 low); security-reviewer pass
- Round 3, on a24bd3d: reviewer pass; security-reviewer pass

What the last round left open, in the reviewers' words:

**security-reviewer**: what it left open is not written here, since anyone can read this repository (`public` in `honsha.json`). Its report is on the machine that made the review, in the plugin's folder inside git's own.

### Verification

- `pnpm check`: passed
- `mkdir -p coverage && node --test --experimental-test-coverage --test-reporter=dot --test-reporter-destination=stdout --test-reporter=lcov --test-reporter-destination=coverage/lcov.info`: passed
- gitleaks: no secret in the work's commits
- coverage: the tests run 98% of the 269 lines that the change adds and the coverage report counts, and the profile asks for 90%
- changed since the plan was approved, in commit a7bfa2a: Scope, Plan

Verified on commit 5986d07 by `honsha work check`, and closed on 2026-12-14 by `honsha work close`.
