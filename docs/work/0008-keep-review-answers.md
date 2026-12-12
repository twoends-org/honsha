# 0008 Keep every answer of a review, and leave only the work's own file out of what it reads

- Lane: planned
- Status: closed
- Branch: work/0008-keep-review-answers
- Backlog: 0053
- Opened: 2026-12-12
- Closed: 2026-12-12

## Intent

> Close as many entries of the backlog as possible, as fast as possible, in parallel too. This work carries out two
> of them. Entry 0053: a session ran honsha review again, after a correction, before it ran honsha review record for
> round 2, whose security reviewer had failed the change; the command built round 2 again on the new commit in the
> same folder, and the failed answers were lost without being recorded, so a round that fails leaves no trace when its
> author does not record it; make honsha review record such answers first, or refuse until they are recorded. Entry
> 0038: REVIEWED in scripts/lib/work.ts leaves all of docs/work/ out of the diff, of the sensitive-path check and of
> the coverage, so earlier works' files and anything else under that folder are never read; leave out the current
> work's file alone.

## Scope

In:

- `honsha review` records the answers kept for the last round before it decides anything: whether a round stands,
  whether to build a new one, the three-round limit.
- A round that holds at least one recorded report is never replaced: the next round takes the next number. A round
  with no answer at all still gives its number to the next.
- A round counts once among the rounds failed alone when its first failing report is recorded.
- `reviewKeep` keeps a reviewer's first answer for a round; a later one does not replace it.
- `REVIEWED` becomes a pathspec for each work that leaves out `docs/work/<name>.md` alone, passed to every consumer:
  the reviewers' diff and Files list, `sameChange`, `changedSince` (sensitive paths, dependency trigger, the quick
  lane's check), and the added lines that coverage measures.
- The pack's line on what is not the reviewers' to read, and the "nothing to review" message.

Out:

- `honsha review record` and its words stay; `honsha work check` stays read-only.
- The pack's `earlier` stays the last complete round.
- `assessKeep`'s overwrite of a kept answer: a backlog entry of its own.
- `heldClosed`, which already leaves out only the work's own file; the edit gate; the hooks, agents and skills.

## Acceptance criteria

1. When `honsha review` runs while answers are kept for the last round and not recorded, it records them first, in
   the lines that `honsha review record` prints, before any gate runs; no kept answer is erased and no `.answer` file
   is left.
2. On the same change, `honsha review` run after the agents answered names no agent to start: it says the round
   passed already, or that it failed and must be corrected.
3. A round that holds a recorded report is kept when the change moves on, and the new round takes the next number;
   the work's Review lists the kept round, with "not recorded" for a missing reviewer. A round that holds no answer
   still gives its number to the next.
4. A round counts once among the rounds failed alone, when its first failing report is recorded; two failing reports
   raise the count by one; after three rounds that each hold one reviewer's failing report, `honsha review` refuses the
   next until the person writes.
5. A second answer of the same reviewer for the same round does not replace the one already kept.
6. A change to another work's file, or to any other file under `docs/work/`, appears in the pack's Files list,
   `diff.patch` and `since.patch`, in the security reasons, in the dependency scan trigger and in the coverage of
   added lines; the current work's file does not.
7. After a round passed, a commit of another file under `docs/work/` makes `honsha work check` say that the change is
   not the one the round read; a commit of the work's own file alone still closes.
8. A branch that changes nothing but its own work's file has nothing to review, in words that name that file.
9. The pack names the work's own file as not the reviewers' to read, and no longer says that all of `docs/work/` is
   not theirs.
10. `honsha verify` passes, and `pnpm evals --runs 1 --ablation none` has run once.

## Plan

1. 0038, tests first: a work whose branch edits an earlier work's file and adds `docs/work/migrations/1.sql` shows both
   in the pack and calls the security reviewer (today: "nothing to review"); `docs/work/sub/package.json` triggers the
   dependency scan; `docs/work/a.js` below the minimum blocks the check; after a passed round, a commit of
   `docs/work/notes.md` makes the check refuse; the pack's line has its new words.
2. 0038, code: `reviewedPaths(work)` in `scripts/lib/work.ts` replaces `REVIEWED`, so that the compiler lists every
   consumer; `changedSince`, `linesAdded`, `workCoverage`, `sameChange`, `changedPaths` and `review()` take the work's
   name; `renderPack`'s line in `scripts/lib/review.ts`.
3. 0053, tests first: a failing answer kept and not recorded, then a correction and `honsha review`: it records the
   answer and builds round 2 (today round 1 is rebuilt and the answer erased); a passing answer and `honsha review` on
   the same change says it passed already; a round with one reviewer's failing report recorded is kept; three such
   rounds stop the fourth; a second `reviewKeep` does not replace the first.
4. 0053, code in `scripts/commands/review.ts`: split `reviewRecord` into `recordAnswer` (checks, write, lines, the
   failed-alone count at the round's first failing report) and `whatNext`; `recordKept` records each kept answer of
   the last round; `review()` calls it before `readRounds`; the next round's number follows the last round that holds
   a report; `reviewKeep` returns early where an answer is kept.
5. `docs/project/data-model.md`: a reviewer's answer, kept or recorded, is never erased; when `honsha review` records
   what is kept; when a round counts as failed.
6. `honsha verify`, the evals once, and a trial with `node scripts/start.mjs cli review` in a temporary repository.

Assumptions: kept answers exist only for the last round; nothing but works' files lives under `docs/work/` today; work
names hold no glob characters.

What could go wrong: an agent that ends while `honsha review` runs (a narrow race, to be named under Left over);
double counting of a failed round (tested).

Set aside: refusing until the answers are recorded (ceremony that the command can do itself); recording inside the
hook (its lines would not reach the session); making other works' files a security reason.

Approved: Yes, I approve everything: the seven works of the wave, with their lanes, plans and recommended choices.

## Outcome

### What changed

`honsha review` records the answers kept for the last round before it decides anything, in the lines that
`honsha review record` prints: a failing answer that was kept and not recorded is no longer lost when the change moves
on, and on the same change the command says that the round passed already, or that it failed, instead of naming the
agents again; where that round brings the rounds failed alone to the limit, it stops for the person, as
`honsha review record` does. A round that holds a recorded report is never built again: the next takes the next
number, and the work's Review lists the kept round, with "not recorded" for a missing reviewer; a round with no answer
still gives its number to the next. A round counts once among those failed since the person last wrote, at its first
failing report, so three rounds that each hold one reviewer's failing report stop the fourth. `reviewKeep` keeps a
reviewer's first answer for a round. `reviewedPaths(work)` in `scripts/lib/work.ts` replaces `REVIEWED`: only the
work's own file is left out of the reviewers' diff, Files list and `since.patch`, of `sameChange`, of `changedSince`
(security reasons, dependency scan, the quick lane's check) and of the coverage of added lines; the pack names that
file as not the reviewers' to read, and "nothing to review" names it. `docs/project/data-model.md` says when a kept
answer is recorded, that none is erased but in the narrow race below, and when a round counts as failed.

### Deviations

- `review()` records what is kept on the last round as `readRounds` read it, and `recordAnswer` updates that round in
  place, instead of calling `recordKept` before `readRounds`: the rounds are read once, and every decision sees the
  recorded answers all the same.
- Reopened after the other works of its wave were merged, as the person asked, to be merged last: `main` is brought
  into the branch, and its two conflicts keep both sides, the pull request's text beside the answers' rule in
  `docs/project/data-model.md`, and the test of a name that git quotes beside the one of the works' folder in
  `scripts/commands/measures.test.ts`.

### Left over

- A narrow race: a reviewer's agent that ends while `honsha review` runs, after the kept answers were recorded, keeps
  its answer in the last round's folder; where that round held no answer, the new round replaces its folder, and the
  answer with it.
- On the same change, below the limit of rounds, `honsha review` that records a failing answer ends with its own
  refusal ("round N failed ...: correct what fails it"), without the lines that `honsha review record` adds after a
  failed round (show a contested finding in the change, write the lesson).
- The README's line on `honsha review` does not say that it records the answers kept first.

### Review

- Round 1, on 02806b1: reviewer fail (1 medium, 1 low); security-reviewer pass
- Round 2, on 787709b: reviewer pass; security-reviewer pass
- Round 3, on 250df59: reviewer pass; security-reviewer pass

What the last round left open, in the reviewers' words:

**security-reviewer**: what it left open is not written here, since anyone can read this repository (`public` in `honsha.json`). Its report is on the machine that made the review, in the plugin's folder inside git's own.

### Verification

- `pnpm check`: passed
- `mkdir -p coverage && node --test --experimental-test-coverage --test-reporter=dot --test-reporter-destination=stdout --test-reporter=lcov --test-reporter-destination=coverage/lcov.info`: passed
- gitleaks: no secret in the work's commits
- coverage: the tests run 100% of the 105 lines that the change adds and the coverage report counts, and the profile asks for 90%

Verified on commit 250df59, 2026-12-12, by `honsha work close`.
