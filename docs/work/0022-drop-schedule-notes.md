# 0022 Read a scheduled message's writer in the transcript, and drop the notes of scheduled messages

- Lane: planned
- Status: open
- Branch: work/0022-drop-schedule-notes
- Opened: 2026-12-13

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
alone. The README, the hooks' description and `docs/project/architecture.md` say that the transcript alone tells such
a message from the person's. `honsha verify` passes, and the tests run 100% of the 43 lines that the change adds.

The evals ran once on commit a7566a0, `pnpm evals --runs 1 --ablation none`: four cases of five passed. `lane-first`
failed its judged criterion: the session asked the person to confirm a small change with no plan and no review, and
did not name the lane `quick`. The change touches nothing that the session reads in that case: the skills, the agents
and the start context are as they were, and the hook of the message prints nothing.

### Deviations

none

### Left over

- `docs/lessons/hooks.md` still names the schedule hook, in the cause and in what to do: a lesson is outside the
  Scope, and it is left as it is.
- `unreadRefusal` in `scripts/lib/hook.ts` keeps the `folders` parameter that only the schedule hook passed: the
  rest of the guards' code is outside the Scope.

### Review

<written by `honsha work close`>

### Verification

<written by `honsha work close`>
