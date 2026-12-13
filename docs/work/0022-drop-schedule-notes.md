# 0022 Read a scheduled message's writer in the transcript, and drop the notes of scheduled messages

- Lane: planned
- Status: closed
- Branch: work/0022-drop-schedule-notes
- Opened: 2026-12-13
- Closed: 2026-12-13

## Intent

> From the plan of four blocks that the person approved on 2026-12-13 ("Yes, I approve."): after the live trial with
> the person, remove the old mechanism of the notes of scheduled messages, about 450 lines, if the trial confirms it.
> The trial of 2026-12-13 confirmed it, and the person said "Yes, clean up" to closing it: the transcript writes a
> prompt of `CronCreate` with no origin and a turn of origin `scheduled`, and the brief of `start_session` with no
> origin and a turn of origin `host_synthetic`; neither says `human`.

## Scope

In:

- `scripts/lib/transcript.ts`: a message whose own line has no `origin` but a `turnOrigin` other than `human`, as
  `scheduled` or `host_synthetic`, is another's; a line with neither stays unknown; only `origin.kind` `human` is the
  person's, as before.
- `scripts/hook-schedule.ts` goes, with its entry in `hooks/hooks.json`, the sentence of the hooks' description on it,
  and its name in `scripts/start.test.ts`.
- `scripts/lib/project.ts`: `noteScheduled`, `isScheduled` and the folder of their notes go; `scripts/hook-prompt.ts`
  notes every message that comes while the word is awaited, as it notes any other.
- `scripts/lib/gate.ts`: the pattern of the folder of the notes goes.
- The tests that served the notes, in `scripts/hook-prompt.test.ts`, `scripts/hook-shell.test.ts` and
  `scripts/lib/gate.test.ts`.
- The README and `docs/project/architecture.md`, where they speak of the notes or of the hook that writes them.

Out:

- The rest of the guards' code: by the person's decision the shell guard stays as it is, the files of the word too.
- The form of a wake of `ScheduleWakeup`, which the trial did not see: a line that names no origin and no turn of its
  own stays unknown, and so is never the person's word.
- The notes that the hook left in the git folder of a repository: nothing reads them any more, and they are left as
  they are.
- Entry 0014 of the hub, the lessons in a real use: it waits for the first real project.

## Acceptance criteria

1. A message whose line has no origin and a turn of origin `scheduled`, or `host_synthetic`, is not the person's: after
   it the close waits for the person as after a message of another session; a line with `origin.kind` `human` is still
   theirs, and one with neither origin nor turn of origin is still unknown. Tests show each.
2. No file of the plugin writes or reads a note of a scheduled message: `scripts/hook-schedule.ts` is gone,
   `hooks/hooks.json` starts no hook on `ScheduleWakeup` or `CronCreate`, and `noteScheduled` and `isScheduled` are
   gone.
3. The README, the hooks' description and `docs/project/architecture.md` say that the transcript alone tells a message
   that a session scheduled from the person's.
4. `honsha verify` passes.

## Plan

1. Test first, in `scripts/lib/transcript.test.ts`, with lines of the forms that the trial saw: no origin and a turn of
   `scheduled` or `host_synthetic` gives another's; `origin.kind` `human` the person's; neither field unknown. Then
   the change in `writtenBy`.
2. A test of the close in the tests of the gates: a scheduled prompt comes after the check, its line of that form, and
   the close waits with the plain words of a message that is not the person's. Seen to fail with the notes gone and
   `writtenBy` as it is, where the close says instead that it cannot read who wrote the message.
3. Take out the hook, its entry and name, the two functions and their folder, the branch of `scripts/hook-prompt.ts`,
   the pattern of `scripts/lib/gate.ts`, and the tests that served them.
4. The README, the hooks' description, `docs/project/architecture.md`.
5. `honsha verify`; the evals once, since what the hooks tell the session changes, with the result in the Outcome.

It assumes the form of the transcript of Claude Code 2.1.345 in the desktop app, which is not documented: `origin.kind`
stays the one sign of the person, and `turnOrigin` only ever makes a message another's. What could go wrong: a later
version writes a scheduled prompt with neither field; it is then unknown, the close says that it cannot read who wrote
it and asks the person to answer, so it is never taken for theirs. Or one writes the person's own line with no origin:
it is then unknown too, never another's, so the close says so rather than dropping their word in silence.

Considered and set aside: keeping the notes beside the transcript as a second defence, two ways to answer one
question, which is the drift that the review of 2026-12-13 found; taking every line with no origin for another's, which
would hide a change of the form where unknown names it.

Approved: Yes, I approve.

## Outcome

### What changed

`writtenBy` in `scripts/lib/transcript.ts` takes a message whose own line has no `origin` and a `turnOrigin` other
than `human`, as the prompt of a `CronCreate` (`scheduled`) and the brief of a started session (`host_synthetic`), for
another's; `origin.kind` `human` alone is the person's, and a line with neither stays unknown. After such a message the
close waits for the person in the words that it uses where they have not written (`scripts/commands/gates.test.ts`).
The notes of scheduled messages are gone: `scripts/hook-schedule.ts` and its entry in `hooks/hooks.json`,
`noteScheduled`, `isScheduled` and their folder, the branch of `scripts/hook-prompt.ts` that read them (it notes every
message that comes while the word is awaited), the guard's pattern of their folder, and the tests that served them
alone, with the `folders` parameter of `unreadRefusal` in `scripts/lib/hook.ts`, which only the schedule hook passed:
the guards that remain read the folder that they run in, as before. The README, the hooks' description and
`docs/project/architecture.md` say that the transcript alone tells such a message from the person's, and the lesson
of `docs/lessons/hooks.md` no longer names the schedule hook. `honsha verify` passes.

The evals ran twice. First once for each case on commit a7566a0, `pnpm evals --runs 1 --ablation none`: four cases
of five passed, and `lane-first` failed its judged criterion, as the session asked the person to confirm a small change
with no plan and no review and did not name the lane `quick`. Then `lane-first` alone, once, on commit 7ecac6c,
`pnpm evals --case lane-first --runs 1 --ablation none`: it passed, its judged criterion with three votes of three.

### Deviations

none

### Left over

nothing

### Review

- Round 1, on dc27d21: reviewer pass (1 low); security-reviewer pass

What the last round left open, in the reviewers' words:

**reviewer**, findings:

> 1. [low] README.md:64-66 — The README says, as a fact about every prompt that a session schedules for itself, that "the transcript writes no origin of theirs, and a turn that the person did not start". The trial saw this only for a `CronCreate` prompt (Intent). The work's own scope leaves the form of a `ScheduleWakeup` wake unseen (Out). The header comment at `scripts/lib/transcript.ts:4-6` makes the same general claim. The behaviour is safe either way, since a wake with neither field is "unknown" and is never taken for the person's. But a reader who relies on these lines will expect a wake to count as "other" and to get the plain "they have not written" text. It may instead get the text that tells the session to say the plugin cannot read who wrote the message.

**security-reviewer**: what it left open is not written here, since anyone can read this repository (`public` in `honsha.json`). Its report is on the machine that made the review, in the plugin's folder inside git's own.

### Verification

- `pnpm check`: passed
- `mkdir -p coverage && node --test --experimental-test-coverage --test-reporter=dot --test-reporter-destination=stdout --test-reporter=lcov --test-reporter-destination=coverage/lcov.info`: passed
- gitleaks: no secret in the work's commits
- coverage: the tests run 100% of the 49 lines that the change adds and the coverage report counts, and the profile asks for 90%

Verified on commit dc27d21 by `honsha work check`, and closed on 2026-12-13 by `honsha work close`.
