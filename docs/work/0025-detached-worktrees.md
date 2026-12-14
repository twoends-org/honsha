# 0025 Let honsha work clear take the worktree that an archived session left without a branch

- Lane: planned
- Status: closed
- Branch: work/0025-detached-worktrees
- Backlog: 0071
- Opened: 2026-12-14
- Closed: 2026-12-14

## Intent

> Met in use on 2026-12-14, the first time that `honsha work clear` ran: archiving a session of the platform takes the
> HEAD of its worktree off its branch, and keeps the folder, its record in git and its branches. `honsha work clear`
> then cleared the branches of the merged works, but left their three worktrees, since it takes no worktree without a
> branch; they were removed by hand. The flow agreed in work 0023 is to archive a work's session at its merge and then
> to run `honsha work clear`, so every close meets it. The person asked for the entry and for it to be taken on at
> once.

> The form, chosen on 2026-12-14: a worktree on no branch whose commit is exactly the tip of a merged work's branch is
> that work's worktree. It goes with the same checks as today, and before the branch, which stays wherever the worktree
> stays, so that the next clearing finds it again. Two cases stay, each with a line: two worktrees or more at that
> commit, since which is the work's is not known; and one at the commit where the default branch stands too, which
> happens only after a fast-forward merge and is where the skill sends a session to open a work. A worktree on no
> branch at any other commit, even one that the default branch holds, is never taken: so is one that a person keeps to
> look at the past. The order stays: the session is archived first, then the command runs, since a folder that the
> session's process holds cannot be removed. The branches that the platform made for the sessions of works opened
> before work 0023 need nothing of the plugin.

## Scope

In:

- `clearMerged` in `scripts/commands/work.ts`: a merged work's worktree is the one that has its branch taken out, or,
  where none has, the one on no branch, other than the main folder, whose commit is the branch's tip. That one is
  removed by `removeWorktree`, with the same checks as today, and then the branch is deleted; where the worktree stays,
  for any reason, the branch stays too, with a line. Where two worktrees or more on no branch stand at the tip, or the
  default branch stands at that commit too, each is named with the reason and none is touched, and the branch stays.
  A worktree is taken for one work at most.
- `honsha work new`, which clears by the same function: the same.
- `scripts/lib/worktrees.ts`: each worktree's commit, as git lists it; `removeWorktree` checks that a worktree on no
  branch is still on no branch, at the same commit, as it checks today that one on a branch is still on it.
- Tests, the README, `docs/project/architecture.md`, and a lesson of the machine, `claude-code`, on what archiving a
  session leaves.

Out:

- A worktree on no branch whose commit is no merged work's tip, even one that the default branch holds: not touched,
  and not named.
- The repository's main folder on no branch: never a work's worktree, as today. Where it stands at a merged work's
  tip, the branch is cleared as where no worktree stands on it, since the default branch holds all of it.
- A worktree whose branch an earlier clearing deleted, as the three of 2026-12-14: nothing links it to a work any
  more. Those three were removed by hand.
- The branches that the platform makes for a session's worktree: since work 0023, `honsha work new` deletes the branch
  that it starts from, where that held nothing of its own and follows no other, so a work opened since leaves none;
  those that works opened before left were removed by hand. A rule for them would have to know a platform's branch by
  its name, or take any branch with no upstream that the default branch holds, the person's own too.
- The hub's flow at a merge, archiving the work's session and then running `honsha work clear`: unchanged, and the
  hub's.
- The platform's archiving, the host and what is fetched: unchanged.

## Acceptance criteria

1. After a work is merged on the host by a merge commit and its worktree is taken off its branch at the branch's tip,
   as archiving its session does, `honsha work clear` removes that worktree, its folder and git's record of it, and
   deletes the work's branch and origin's ref of it, with a line for each; a link inside the worktree to a folder
   outside leaves that folder's files as they were.
2. Such a worktree that is locked, holds a submodule, holds anything uncommitted or untracked, or holds the folder
   that runs the command or another worktree, stays, with a line that names it and the reason; the work's branch stays
   with it.
3. Where two worktrees or more on no branch stand at the tip of a merged work's branch, or where the default branch
   stands at that commit too, none of them is touched: a line names each, with the reason, and the branch stays.
4. A worktree on no branch whose commit is no merged work's tip is not touched and not named, even where the default
   branch holds its commit.
5. `honsha work new` clears such a worktree as `honsha work clear` does.
6. `honsha verify` passes, and the README and `docs/project/architecture.md` say how a merged work's worktree is found.

## Plan

Steps:

1. The tests first, seen failing for the reason that the change removes. In `scripts/lib/worktrees.test.ts`: the
   listing gives each worktree's commit; a worktree on no branch is removed by `removeWorktree` where it is still at
   its commit, and stays, with the reason, where it moved to another commit or onto a branch. In
   `scripts/commands/work.test.ts`, with the host and the merges that the tests of work 0023 use, and the archiving
   made by `git switch --detach` in the worktree: criteria 1 to 5.
2. `scripts/lib/worktrees.ts`: `Worktree` gains `head`, the commit that git lists for it (`HEAD <commit>`).
   `removeWorktree` compares where the folder stands with where git listed it: on a branch, that branch; on none, no
   branch and that commit, read by `git rev-parse` in the folder. The reason says both, as "it is on other now, not at
   1a2b3c4 on no branch".
3. `scripts/commands/work.ts`, `clearMerged`: the worktrees on no branch but the main folder, grouped by their commit.
   For each merged branch of its own: the worktree that has it taken out, as today; where none has, those at its tip.
   None: the branch is deleted, as today. One, and the default branch is at another commit: `removeWorktree`, then the
   branch, and the worktree leaves its group, so that no other branch takes it. Otherwise a line `left` for each, with
   the reason, and the branch stays. The lines name the worktree on no branch as such, as "the worktree <folder>, of
   work/0001-first, on no branch at its tip". `workClear`'s comment says that its session is archived first.
4. The README's paragraph on `honsha work clear` and the flow in `docs/project/architecture.md`.
5. A lesson of the machine, `claude-code`: archiving a session of the platform takes HEAD off its worktree's branch
   and leaves the folder, its record in git and its branches; `honsha work clear`, run after it, takes such a worktree
   by its commit. It is written outside the repository, by `honsha lesson add machine claude-code`.
6. `pnpm install --frozen-lockfile`, `honsha verify`; the evals once, `pnpm evals --runs 1 --ablation none`, since the
   lines that `honsha work new` and `honsha work clear` print, which a session reads, change; then the review.
7. A trial on a temporary repository with a home of its own, with this work's copy of the plugin
   (`node <worktree>/scripts/start.mjs cli`): a host, a work in a worktree with a junction in `node_modules`, the
   merge on the host, the worktree taken off its branch, then `honsha work clear`.

What it assumes:

- Archiving a session takes HEAD off the branch at the branch's own commit: work 0023 tried it on 2026-12-14, and the
  archiving "only takes HEAD off the branch", leaving the files as they were. The hub's session saw it on the three
  worktrees of 2026-12-14, with `git worktree list` before and after: each stood on no branch at its branch's tip.
- A merged work's tip is a commit of that work alone, its close, and the host merges by a merge commit, so that the
  default branch's tip is another commit. Where it merges by a fast-forward, the default branch stands at the work's
  tip until it moves on: the worktree is then named and left, and goes at a clearing after the default branch moved.

What could go wrong:

- A worktree that a person keeps on no branch at exactly a merged work's tip, holding nothing uncommitted, is taken
  for the work's: all that its files hold is in the default branch. What git ignores there goes with it, as for a
  worktree on the work's branch.
- A session that stands on no branch at a merged work's tip and has not been archived: on Windows its folder cannot be
  removed whole, the line says so, and git keeps its record; elsewhere it is removed, as a worktree on the work's
  branch is today. The flow archives the session first.
- HEAD may be taken off the branch a little after the platform says that the session is archived: on 2026-12-14 one
  worktree was still on its branch when `honsha work clear` ran, and on no branch only after. A clearing in between
  finds it on its branch, and where it leaves it, the branch stays, as it does today, so that the next clearing finds
  the worktree by its commit; one that finds it moved off the branch meanwhile leaves it, with the reason.
- Keeping the branch where the worktree stays prints the same line at each clearing until the person sorts it out:
  that is the point, since the branch is what links the worktree to its work.

Considered and set aside:

- Any worktree on no branch whose commit the default branch holds: so is any old commit, as a worktree that a person
  keeps to look at the past.
- git's log of the worktree's HEAD, taking it only where its last move was off the work's branch: it hangs on how the
  platform takes HEAD off, which cannot be seen once the worktrees are gone, and on that log being kept.
- `honsha work new` writing down the folder where each work is opened, and `honsha work clear` removing that folder:
  a record more to keep, and none for the works opened before.
- No change to the plugin, the hub's session stopping the work's session, running `honsha work clear` and archiving
  after: it leaves a session archived by hand, or by the platform's archiving at a merge.
- Running `honsha work clear` before the archive: the session's process holds the folder.
- Deleting the platform's branches of the sessions in `honsha work clear`: see Scope.

Approved: yes, I approve.

## Outcome

### What changed

- `honsha work clear`, and `honsha work new`'s clearing, take a merged work's worktree that is on no branch, as
  archiving the work's session leaves it, where it alone stands at the tip of the work's branch and the default branch
  does not: it goes with the same checks as one on the branch, and the branch after it. Where it stays, for any
  reason, the branch stays too. Two worktrees or more at the tip, or the default branch at that commit, leave each of
  them and the branch, with a line that says why; a worktree on no branch at any other commit is not touched. A
  worktree on no branch is judged for one work at most: another merged branch at the same commit is cleared as where
  none stands, as round 1's finding 1 of the reviewer asked.
- `scripts/lib/worktrees.ts` reads each worktree's commit, and `removeWorktree` removes one on no branch only where
  it still stands at that commit.
- The README and `docs/project/architecture.md` say so. A lesson of the machine, `claude-code`, says what archiving a
  session leaves, and to run `honsha work clear` once the worktree shows as detached.
- A trial on a temporary repository with a home of its own, with this work's copy of the plugin: a work opened in a
  worktree with a junction in `node_modules`, merged on a bare host by a merge commit, taken off its branch by
  `git switch --detach`; `honsha work clear` removed the worktree, the branch and origin's ref, left the folder that
  the junction led to as it was, and said at a second run that there was nothing to clear.
- The evals ran once for each case, `pnpm evals --runs 1 --ablation none`: five of five passed.

### Deviations

none

### Left over

- The hub's flow at a merge: HEAD may leave the branch a little after the platform says that the session is archived,
  so the hub's session can wait until `git worktree list` shows the worktree as detached before it runs
  `honsha work clear`, as the machine's lesson says. A clearing that runs earlier finds the worktree on its branch, as
  work 0023 does, with the session's process possibly still standing in it. A change of the hub's, not of the plugin.

### Review

- Round 1, on fa202c6: reviewer pass (1 low); security-reviewer pass
- Round 2, on a98274f: reviewer pass; security-reviewer pass

What the last round left open, in the reviewers' words:

**security-reviewer**: what it left open is not written here, since anyone can read this repository (`public` in `honsha.json`). Its report is on the machine that made the review, in the plugin's folder inside git's own.

### Verification

- `pnpm check`: passed
- `mkdir -p coverage && node --test --experimental-test-coverage --test-reporter=dot --test-reporter-destination=stdout --test-reporter=lcov --test-reporter-destination=coverage/lcov.info`: passed
- gitleaks: no secret in the work's commits
- coverage: the tests run 100% of the 65 lines that the change adds and the coverage report counts, and the profile asks for 90%

Verified on commit 26b230c by `honsha work check`, and closed on 2026-12-14 by `honsha work close`.
