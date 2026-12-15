# 0028 Write in the work's file how long the development took

- Lane: planned
- Status: closed
- Branch: work/0028-development-time
- Backlog: 0016
- Opened: 2026-12-15
- Closed: 2026-12-15

## Intent

> The work's file should say how long the development took. The time from the end of the development to the merge is
> the person's own, and need not be tracked. Today the file holds the day it was opened and the day it was closed,
> with no time of day.

On 2026-12-15 the person approved, through the hub's session, the planned lane and the recommended answers ("Yes, the
recommendations"): the development ends when `honsha work check` passes on the commit that the person then closes,
so the time that they take to verify, close and merge is not counted; what is measured is the time elapsed from
`honsha work new` to that moment, nights and the waits for the person inside the work included, not the time that the
session worked; `Opened:` and `Closed:` take the time of day to the minute, with the machine's offset, as
`2026-12-15T10:32+01:00`, and the close adds a line `- Development: 3h 12m`; a work opened before this change has no
time and gets no `Development` line; a reopened work does not count the time between its close and its reopening,
only the new stretch from the reopening to the next check that passes, and while it is reopened its file holds a line
`- Reopened:` with the time.

## Scope

In:

- The header of the work's file: `Opened:` and `Closed:` as a moment, the new lines `Development:` and `Reopened:`.
- `honsha work new`, `honsha work close` and `honsha work reopen`, and `honsha assess`, which opens a work.
- The files of the person's word in git's own folder, which keep the moment the commit became ready until the close.
- The form of the work's file in `templates/`, `docs/project/data-model.md` and `docs/project/architecture.md`.

Out:

- The works already in `docs/work/`: their days stay as they are, and nothing is written back into them.
- The time from the end of the development to the merge, and the time that the session worked.
- The other days that the plugin writes: the `Verification` sentence, an assessment's `- Assessed:`, a lesson's day.
- The hub and its backlog's entries.
- A command that sums or lists the works' durations.

## Acceptance criteria

1. `honsha work new` writes `- Opened:` as the day and the time to the minute on the machine's clock, with its offset,
   as `2026-12-15T10:32+01:00`.
2. `honsha work close` writes `- Closed:` in the same form, and `- Development: <hours>h <minutes>m`, as `3h 12m`:
   the time from the opening to the moment `honsha work check` passed on the commit that the person answered on. The
   time after that moment is not counted.
3. The time is elapsed, not worked: the nights and the waits for the person inside the work count.
4. `honsha work reopen` writes `- Reopened:` and the moment in place of `- Closed:`, and keeps `- Development:`; the
   next close adds to it the stretch from the reopening to its own check that passed, and the time between the close
   and the reopening is not counted.
5. A work whose stretch has no known start closes with no `Development` line: one opened before this change, whose
   `Opened:` is a day, or one reopened after a close that wrote none. So does a stretch whose end comes before its
   start, as after the clock was set back.
6. `docs/project/data-model.md` says the new fields and where the moment of the check is kept.
7. `honsha verify` passes.

## Plan

1. Tests first, seen to fail: in `scripts/lib/work.test.ts`, the moment's form and reading, the duration's form, a
   close that writes `Closed` and `Development`, a reopen that writes `Reopened` and keeps `Development`, and the cases
   of criterion 5; in `scripts/commands/work.test.ts`, a work opened, checked and closed on the person's word whose
   `Development` is the time from `Opened` to the check's moment, which the test sets on the file that waits for the
   word, and a work reopened and closed again that adds the second stretch alone; in the tests of `project.ts`, that
   the person's word keeps the moment the commit became ready.
2. `scripts/lib/work.ts`: `momentOf(now)`, the moment as `2026-12-15T10:32+01:00` on the machine's clock; a strict
   reading of a moment, which gives none for a day; the duration's form, hours that are not cut into days, and its
   reading. `closeWork` takes the moment of the close and the moment the commit became ready: it writes `Closed`,
   takes `Reopened` away, and writes `Development` as the earlier one, where the work was reopened, plus the stretch
   from `Reopened`, or else `Opened`, to the ready moment, or no line where criterion 5 says so. `reopenWork` takes the
   moment and writes `Reopened` in place of `Closed`.
3. `scripts/lib/project.ts`: the person's word moves the file that waits for it to the file of the commit answered,
   by a rename that keeps its time, which is already the plugin's moment of readiness for a relay; `readyAt(root,
head)` gives that time where the commit answered is this one, else none.
4. `scripts/commands/work.ts` and `scripts/commands/assess.ts`: `workNew`, `workClose`, `workReopen` and `assess`
   take the moment from `scripts/cli.ts`, which gives `new Date()`, as they take the day today, so that the tests set
   it; the close takes the ready moment from `readyAt`; the `Verification` sentence keeps the day.
5. `templates/work.md` names the moment it is filled with; `docs/project/data-model.md` gives `Opened`, `Closed`,
   `Reopened` and `Development` and says that the file of the commit answered keeps the time it became ready;
   `docs/project/architecture.md` says that the close writes how long the development took.

Assumptions: the time of the file that `honsha work check` writes when it passes is the moment the commit became
ready, as the relay's reading of the word already takes it; a rename keeps a file's time on Windows and on Linux, and
replaces the file there; nothing reads `Opened:` or `Closed:` as a day, since only the tests and the fixtures of two
evals write them, and these stay valid as works opened before the change.

What could go wrong: a move of the machine to another zone between opening and check is counted right, since each
moment carries its offset; a clock set back gives a stretch that ends before it starts, which writes no line rather
than a wrong one; a close cut short and taken up again finds the file closed as the first run wrote it, `Development`
included; `Opened` drops the seconds, so the duration is rounded to the minute; this very work was opened with a day
and will close with no `Development` line.

Considered and set aside: the time that the session worked, read from the transcripts, which the person did not
choose; the time of the work's last commit as the end, which misses the rounds and checks that come after it; the
ready moment written in the content of the word's files, which would change their form, where the lines of
`Verification` follow the commit, for a time that the file already holds; days in the duration, since hours alone add
up and read alike from one work to the next.

Approved: "Yes, I approve the plan", the person on 2026-12-15, relayed from the hub's session.

## Outcome

### What changed

- `honsha work new` writes `- Opened:` as a moment, the day and the minute on the machine's clock with its offset,
  as `2026-12-15T10:32+01:00`; `honsha assess` opens its work so too.
- `honsha work close` writes `- Closed:` as a moment and `- Development: <hours>h <minutes>m`: the time from the
  opening to when the commit that the person answered on became ready for them, nights and waits included, and not
  the time that they took after it.
- `honsha work reopen` writes `- Reopened:` in place of `- Closed:` and keeps `- Development:`; the next close adds
  the stretch from the reopening, so the time that the work lay closed is not counted.
- A work opened with a day alone, reopened after a close that wrote no `Development`, or whose stretch ends before it
  starts closes with no `Development` line.
- The person's word now renames the file that waits for it, which keeps its time: `readyAt` in
  `scripts/lib/project.ts` gives the close that moment.
- `docs/project/data-model.md` gives the new fields and how the development is counted; `docs/project/architecture.md`
  says that the close writes it.

### Deviations

The formatter moved one line of the approved plan to the start of its line, its words unchanged.

### Left over

This work was opened before the change, with a day alone, and closes with no `Development` line.

### Review

- Round 1, on 38930e4: reviewer pass (2 low); security-reviewer pass

What the last round left open, in the reviewers' words:

**reviewer**, findings:

> 1. [low] scripts/lib/work.ts:320 — Without a `Reopened` line the close counts from `Opened` and ignores any `Development` already in the header. A work closed by this version but reopened by an older one would keep its `Development` line and get no `Reopened` line. Its next close would then count the days it lay closed, which goes against criterion 4. Treating a `Development` line without `Reopened` on an open work as unknown would make that close write no line instead of a wrong one. This needs two plugin versions on one work, so it is not ordinary use.
> 2. [low] scripts/cli.ts:83 — According to the pack, no test runs the lines that pass the clock to `work new`, `work reopen` and `assess` (scripts/cli.ts:83, 140, 234). The types require a `Date`, and these lines were not run by any test before the change either, so the risk is small. Still, no test shows that the real commands write the moment of the machine's clock.

**security-reviewer**: what it left open is not written here, since anyone can read this repository (`public` in `honsha.json`). Its report is on the machine that made the review, in the plugin's folder inside git's own.

### Verification

- `pnpm check`: passed
- `mkdir -p coverage && node --test --experimental-test-coverage --test-reporter=dot --test-reporter-destination=stdout --test-reporter=lcov --test-reporter-destination=coverage/lcov.info`: passed
- gitleaks: no secret in the work's commits
- coverage: the tests run 97% of the 136 lines that the change adds and the coverage report counts, and the profile asks for 90%

Verified on commit 4ea363e by `honsha work check`, and closed on 2026-12-15 by `honsha work close`.
