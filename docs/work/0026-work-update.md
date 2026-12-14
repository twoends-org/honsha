# 0026 Bring the default branch into a work

- Lane: planned
- Status: closed
- Branch: work/0026-work-update
- Backlog: 0009
- Opened: 2026-12-14
- Closed: 2026-12-14

## Intent

> A command of the plugin, `honsha work update`, which brings the default branch of `origin` into the work with a
> merge, never a rebase; mends by itself the conflicts of lessons of the same topic; stops at any other conflict and
> names its files; and says that the work takes another round of review.

Works that run side by side and are merged one after the other make the others bring the default branch in by hand,
as works 0008, 0015 and 0016 did on 2026-12-12 and 2026-12-13.

## Scope

In:

- `honsha work update`, a new command with no option, in `scripts/commands/work.ts` and `scripts/cli.ts`.
- The mending of a topic's file of lessons where both sides only added lessons to what they had in common, in
  `scripts/lib/lessons.ts`: `docs/lessons/<topic>.md` in every repository, and `lessons/<topic>.md` in the hub's.
- The README, `docs/project/architecture.md` and the skill `work`, which name the command and when it is run.

Out:

- A rebase, in any case: the work's branch is pushed, and nothing is forced.
- A push: the push stays with `honsha work close`, after the review and the person's word.
- Opening a closed work again by itself: `honsha work reopen` stays the person's request.
- The local default branch, which the command does not move: `workBase` reads origin's where the last fetch left it
  ahead.
- The shell guard of `scripts/lib/gate.ts`: a merge by hand on a work's branch stays allowed, and one on the default
  branch stays refused.
- A lesson that one side changed or took out: that conflict is named as any other, and not mended.
- Several sessions in parallel (backlog entry 0013), and several agents in one session.

## Acceptance criteria

1. On a work's branch, `honsha work update` fetches the default branch of `origin` and brings it into the work with a
   merge commit, never a rebase: the work's commits keep their hashes, and the merge commit's parents are the work's
   last commit and origin's branch. Its message is git's own, `Merge remote-tracking branch 'origin/<branch>' into
<work's branch>`, which the plugin's commit-msg hook lets through.
2. Where both sides added lessons to the same topic, in `docs/lessons/<topic>.md`, or in `lessons/<topic>.md` in the
   hub's repository, the conflict is mended by itself: the topic holds the lessons of both, origin's first, and the
   merge is committed where nothing else conflicts.
3. At any other conflict it stops and names each file: the merge stays in progress, the lessons that it mended are
   staged, and it says how to finish the merge (`git add`, `git commit --no-edit`) or go back (`git merge --abort`).
   A lesson that one side changed or took out is such a conflict.
4. Where the mended topic would hold more than 10 lessons, or two lessons with one symptom, its file holds the lessons
   of both sides and stays a conflict, named with the reason, for the session to rewrite.
5. When the merge is made, it says that the work's base moved and that the work takes another round of review
   (`honsha review`); in the quick lane, which has no review, that `honsha work check` runs again.
6. It changes nothing, and says why, on a closed work (`honsha work reopen` first, and its file committed), during a
   merge in progress, with changes that are not committed, which it names, and where origin does not answer the
   fetch. Where origin's branch is in the work already, it says that there is nothing to bring in.
7. Where the profile names no host, it brings in the local default branch, and fetches nothing.
8. It pushes nothing.
9. The README, `docs/project/architecture.md` and the skill `work` name the command, and the skill says when it is
   run.

## Plan

Steps:

1. Tests first, seen to fail: in `scripts/lib/lessons.test.ts` the mending of a topic's text (both sides add, the
   file new on both sides, a side that changed or took out a lesson, a title that differs, the same lesson on both
   sides, more than 10 lessons, one symptom twice); in `scripts/commands/work.test.ts` the command on a repository with
   a bare `origin` (a merge with no conflict, two lessons of one topic, the hub's `lessons/`, another conflict, the
   limit of 10, each refusal, a fetch that fails, a project with no host, nothing to bring in, no push).
2. `mendTopic(base, ours, theirs)` in `scripts/lib/lessons.ts`, on text alone: it splits each side into what stands
   before the first lesson and the lessons, as blocks of text; it mends only where the lessons of the common version
   (none, where the file is new on both sides) open both sides, and the text before them is the same, or changed on
   one side alone. The result holds origin's lessons, then the work's own that origin does not hold. It gives the text
   and, where the result breaks the limit of 10 or holds one symptom twice, the reason that it stays a conflict; null
   where it cannot be mended.
3. `workUpdate` in `scripts/commands/work.ts`: the current work (`currentWork`), refused where it is closed, where git
   has a `MERGE_HEAD`, and where `git status --porcelain` lists anything. Where the profile names a host, `git fetch
origin <branch>`, which stops everything where it fails; the branch to bring in is then
   `refs/remotes/origin/<branch>`, or `refs/heads/<branch>` with no host. Where it is an ancestor of `HEAD`, nothing
   to bring in. Otherwise `git merge --no-ff --no-edit <ref>` through `scripts/lib/git.ts`. Where it conflicts, each
   unmerged path (`git ls-files -u -z`) that is a topic's file of lessons is read in its three stages (`:1:`, `:2:`,
   `:3:`) and mended: written and staged, or written and left a conflict with its reason; every other path is named.
   Where nothing is left unmerged, `git commit --no-edit` ends the merge. It prints what it brought in, and what comes
   next.
4. `honsha work update` in `scripts/cli.ts`, with no option (`nothingMore`).
5. The README's table and a paragraph, the flow in `docs/project/architecture.md`, and one sentence in
   `skills/work/SKILL.md`: when the default branch moved under the work, as after the person merged another work
   first, `honsha work update` brings it in, and the review runs again. The skill changes what a session reads, so
   the evals run once for each case: `pnpm evals --runs 1 --ablation none`.
6. `honsha verify` as it goes, then `honsha review`, its rounds, `honsha work check`.

Assumes:

- The plugin's commit-msg hook lets a first line that opens with `Merge ` through, and git runs it on a merge commit.
- After the merge, `workBase` gives origin's branch as the base, so the review reads the work's own change alone; a
  round stands only on the same base and commit, so the one before stands no more, whatever the command says.
- A work's branch always holds a commit of its own when nothing is uncommitted, since `honsha work new` leaves the
  work's file uncommitted.

What could go wrong:

- A hook of the repository's own, or a setting of the person's git (`merge.ff`, `rerere`), changes what the merge
  does: `--no-ff` is given, and where git fails without leaving a conflict, what it printed is shown and nothing more
  is done.
- A topic's file written by hand, with lines that are no lesson's: the blocks are compared as text, so what is not
  the same on both sides is not mended, and is named.
- Line ends: the stages are read as git holds them, and the mended text is written with the line ends of a lesson
  that `honsha lesson add` writes.
- The hub's repository is known by `isOfHub` with the hub that the machine names; on a machine that names none, a
  `lessons/` folder is no store of lessons, and its conflicts are named.

Considered and set aside:

- A rebase: the branch is pushed, and rewriting it needs a forced push, which the plugin refuses.
- Reopening a closed work by itself: a reopen is the person's request, and `honsha work lane` refuses a closed work
  alike.
- Aborting the merge at a conflict: the session would then merge by hand, and lose the lessons that were mended.
- Committing the merge with a message of Conventional Commits: git's own already passes the hook.
- A shell guard that sends a merge by hand to the command: the review's base already makes any merge take a new
  round.
- A fetch that fails and a merge of what the last fetch left, as `honsha work new` goes on: here the fetch is the
  command's purpose.
- Moving the local default branch, as `honsha work new` does: it moves the folder that has it out, and the review
  reads origin's already.
- Mending a lesson that both sides changed: no real use has met it, and the session judges it.

Approved: "Yes, go ahead" (2026-12-14), on the planned lane and on the plan with the recommended answers

## Outcome

### What changed

- `honsha work update` brings the default branch into the current work with a merge commit: origin's, fetched first,
  where the profile names a host, and the local one where it names none. It pushes nothing, and ends by saying that
  the work's base moved and that its review runs again (`honsha work check` in the quick lane).
- `mendTopic` in `scripts/lib/lessons.ts` mends a topic's file of lessons where both sides only added lessons: the
  ones brought in first, then the work's own. Over the limit of 10, or with one symptom on both sides, the file holds
  the lessons of both and stays a conflict, with the reason. The command mends so `docs/lessons/<topic>.md`, and
  `lessons/<topic>.md` in the hub's repository; at every other conflict it stops, names the files and leaves the merge
  in progress.
- It changes nothing on a closed work, during a merge, over changes that are not committed, and where origin does not
  answer; where the work holds the default branch already, it says that there is nothing to bring in.
- The README, `docs/project/architecture.md` and the skill `work` name the command.

### Deviations

- The merge is given its message where the plan let git write it, in git's own form:
  `Merge remote-tracking branch 'origin/<branch>' into <work's branch>`. Given the whole ref, which keeps a branch of
  the same name from being taken for it, git names `refs/remotes/origin/<branch>` in its message.
- The files in conflict are read from the project's root by `git rev-parse --show-prefix`, since git names them from
  the top of the repository.
- After round 1, the command reads each version of a file in conflict with its mode, from `git ls-files --unmerged`,
  and mends a plain file alone, never a link; and it ends a merge with `git commit --no-edit --cleanup=strip`, since
  git keeps the lines of the conflicts in a message that it does not open for editing.
- After round 1, on the person's word, the branch was rewritten before its first push, so that none of its commits
  holds what the reviewer found in a lesson (round 1, finding 2).

### Left over

nothing

### Review

- Round 1, on 1d8f0d6: reviewer fail (2 medium, 1 low); security-reviewer pass (2 low)
- Round 2, on f006834: reviewer pass (1 low); security-reviewer pass

What the last round left open, in the reviewers' words:

**reviewer**, findings:

> 1. [low] docs/lessons/windows.md:23 — The lesson in the file no longer holds the person's Windows account name. The round-1 commit that wrote the lesson still holds the name in both its long and its 8.3 short form, and that commit stays in the branch's history, which `honsha work close` pushes and the plugin never rewrites. Whether that history is rewritten before the push is the person's call.

**security-reviewer**: what it left open is not written here, since anyone can read this repository (`public` in `honsha.json`). Its report is on the machine that made the review, in the plugin's folder inside git's own.

### Verification

- `pnpm check`: passed
- `mkdir -p coverage && node --test --experimental-test-coverage --test-reporter=dot --test-reporter-destination=stdout --test-reporter=lcov --test-reporter-destination=coverage/lcov.info`: passed
- gitleaks: no secret in the work's commits
- coverage: the tests run 100% of the 231 lines that the change adds and the coverage report counts, and the profile asks for 90%

Verified on commit f006834 by `honsha work check`, and closed on 2026-12-14 by `honsha work close`.
