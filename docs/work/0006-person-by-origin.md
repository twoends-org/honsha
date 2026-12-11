# 0006 Know the person's word by where the platform says it came from

- Lane: planned
- Status: closed
- Branch: work/0006-person-by-origin
- Opened: 2026-12-11
- Closed: 2026-12-11

## Intent

Correct the hook of the person's message first, with the second of the two designs that were put to the person. The
hook takes for the person's no message whose first visible sign is `<`, and the platform now opens every message of
a session that another session started with a system reminder: there the person's word is never recorded, and no
work closes. A message that a subagent or another session sends opens with plain words, which the same rule takes for
the person's. So the hook notes the message alone, and the person's word is taken only where the session's own record,
its transcript, says that a person wrote the message.

## Scope

In:

- `scripts/hook-prompt.ts`: it judges no text any more. Where a commit waits for the person's word, or rounds failed
  since they last wrote, it notes the message's `prompt_id` and `transcript_path`, as the platform gives them. A
  message that a session scheduled for itself is set aside as now.
- `scripts/lib/transcript.ts`, new: says, by a message's id, whether a session's transcript records that a person
  wrote it, that something else sent it, or nothing.
- `scripts/lib/project.ts`: what reads or changes the word first settles the messages noted. One that the transcript
  says a person wrote is the person's word (`personWrote`), one sent by anything else is dropped, and one that the
  transcript does not hold yet waits for the next reading. A commit that becomes ready drops the messages noted before
  it.
- `scripts/commands/work.ts`: where messages came after the commit was ready and the transcript tells of none who
  wrote it, `honsha work close` says that the plugin cannot read who wrote them, and what to tell the person.
- `scripts/lib/gate.ts`: the shell guard knows the file of the noted messages by its name, as it knows the others,
  and refuses a line that runs by hand what notes a message.
- The tests of these; the lines of the README and of `docs/project/` that the change makes untrue.

Out:

- The notes of the messages that a session schedules for itself, and the hook of the tools that schedule them.
- `personWrote()` and `awaitWord()` keep their form, so that `scripts/lib/testing.ts` and `scripts/commands/assess.ts`
  do not change.
- How the shell guard knows that a line starts a session of `claude`.
- A transcript changed on purpose to forge a message: the guards stop the session's mistakes and are no boundary, as
  `docs/project/architecture.md` says.
- The closes of works 0005 and 0006: the installed plugin runs the old hook until this one is merged and installed.

## Acceptance criteria

1. A message that the session's transcript records as written by a person (`origin.kind` is `human`) is the person's
   word on the commit that waits for it, whatever its text, one that opens with the platform's system reminder
   included; it also sets the rounds that failed alone back to none.
2. A message that the transcript records as sent by anything else (a subagent or another session, a notice of a task)
   is not the person's word, whatever its text, one that opens with "Another Claude session sent a message:"
   included. Nor is a message that the transcript does not hold, or holds without an origin, as the first message of
   a session that another session started and a message that a script gives to `claude -p`, nor one that comes to the
   hook without an id or a transcript.
3. A message written before the commit was ready is not the word on it.
4. Where messages came after the commit was ready and the transcript tells of none who wrote it, `honsha work close`
   closes nothing and says that the plugin cannot read who wrote them, and what the session tells the person.
5. The shell guard refuses a line that names the file of the noted messages.
6. `honsha verify` passes.

## Plan

Topics that bear on it: two processes that must agree (the platform writes the transcript late, after the hook has
run); input from outside (the hook's input and the transcript are parsed and checked, and a path is used only as the
absolute path of a `.jsonl` file); absence as a case of its own (a message that the transcript does not hold is
neither the person's nor another's). The card of security holds that the word is never taken on a guess: what cannot
be read is not the person's.

Steps, each with its test written first and seen to fail:

1. `scripts/lib/transcript.ts` and its test: `writtenBy(transcript, id)` gives `"person"`, `"other"` or `"unknown"`.
   It reads the lines of the transcript that hold the id, and takes the entry of type `user` whose `promptId` is the
   id: `origin.kind` `human` is a person, any other kind is something else, and a missing file, entry or origin, or a
   line that is no JSON, is unknown.
2. `scripts/lib/project.ts`: a file of the noted messages in the plugin's folder in git's own, one JSON line each,
   `{ "prompt": <id>, "transcript": <path> }`, checked when it is read, twenty at most. `noteHeard()` adds one;
   `settleHeard()` reads them, calls `personWrote()` once where any is a person's, drops what is settled and keeps what
   is unknown. `answeredOn()`, `failedAlone()` and `countFailedAlone()` settle first; `awaitWord()` settles, then drops
   what is left, then waits. A test that fails today: a message that opens with the system reminder and that the
   transcript says a person wrote is the word on the commit.
3. `scripts/hook-prompt.ts` notes the message where a commit waits or rounds failed alone, and judges no text. Its
   tests are written again on the transcript: the cases of the criteria, the tagged texts of the platform among them,
   and the scheduled messages as now.
4. `scripts/commands/work.ts`: `honsha work close` asks how many noted messages are still unknown, and where there are
   some it says so in place of the line that it waits. `scripts/lib/gate.ts` adds the file's name and `noteHeard` to
   what the guard knows. Their tests.
5. The README's line on the close's word, and `docs/project/data-model.md` where it says how the word is written.

Assumed: Claude Code gives the hook `prompt_id` and `transcript_path` (2.1.340 does; the documentation names both),
and a message's line in the transcript holds the same id as `promptId` and its origin as `origin.kind`, as this
machine's transcripts show. In those of Claude Code 2.1.3xx, of the app and of the terminal, every message that the
person typed has the origin `human`; the reports of subagents and the messages of other sessions have `peer`; the
notices of tasks, a scheduled prompt among them, have `task-notification`; and the first message of a session that
another session started, and every message of a session that a script started, have none. The format of the
transcript is not documented: where it changes, no message is taken for the person's, and the close says why
(criterion 4).

What could go wrong:

- The transcript holds a message's line some time after its hook ran. The commands read it at the next command, a
  turn later at least; a message that is not there yet stays noted and is read again.
- A transcript can be large: it is read once for each noted message that is settled, and those are few.
- Three rounds that failed wait for the person: where the transcript cannot be read, the review keeps waiting, and
  says what it says today. Only the close gets the new line.
- A test that writes a transcript could match the form that this machine shows and not the platform's: the forms of
  the tests are copied from the transcript of this session, ids and words changed.

Considered and set aside:

- The first design: setting the leading system reminders aside and keeping the rule of the first sign. It keeps the
  hole of the plain words of another session's message, and closing it would take a list of the platform's phrases.
- Reading the transcript in the hook itself: the message's line is not in it yet when the hook runs.
- Waiting in the close for a line that is late: the next command reads it anyway.
- Dropping the notes of the scheduled messages: one scheduled prompt alone was seen in this machine's transcripts, so
  the notes stay as a second line, and taking them away is a change of its own.

Approved: Approved.

## Outcome

### What changed

- The hook of a message judges no text. It checks the id and the transcript that the platform gives it, and where a
  commit waits for the person's word, or rounds failed alone, it notes them, with how many bytes the transcript held
  and the commit that waited then; it sets aside a scheduled message as before.
- `scripts/lib/transcript.ts` reads only what the transcript holds past the point where the message's hook ran. The
  first line there whose `promptId` and `turnPromptId` are both the message's id is its own, and its origin decides:
  `human` is a person, another kind is not, and none is not known. A notice of another origin inside a turn is not
  the person's, and what the transcript does not say plainly is not known.
- `answeredOn()`, `failedAlone()` and `awaitWord()` settle the notes first, the newest twenty: a message of the
  person's is their word on the commit that waited when it came, one of another's is dropped, and one that the
  transcript does not tell of yet waits. A commit that becomes ready drops what came before it, and a close forgets
  all.
- Where the transcript does not say who wrote the messages that came after the check on this commit, `honsha work
close` says so and what to tell the person.
- The shell guard knows the folder of the notes by its name, and refuses a line that runs `noteHeard` by hand.
- The README and `docs/project/data-model.md` say how the word is taken; a project lesson, `transcript`, says which
  line of the transcript is a message's own.
- The close's new message tells the session what to do: the evals ran once for each case
  (`pnpm evals --runs 1 --ablation none`), and five of five passed.

### Deviations

- The notes are a folder that holds one file for each message, named by its id, in place of one file of JSON lines:
  hooks that run at once lose no note, as with the notes of scheduled messages, and a note is taken away alone once
  it is settled. An id that is noted already keeps its first note, which a notice inside the same turn would
  otherwise write over.
- A message's own line is the first, past the point where its hook ran, whose `promptId` and `turnPromptId` are both
  its id, not the first that holds its `promptId`: in this machine's transcripts a notice that comes inside a turn
  carries the turn's `promptId`, and a resumed session copies earlier lines with a later one. The hook's id may then
  be its turn's, so a line written before the hook ran says nothing of the message.
- A note keeps the commit that waited when the message came, and the word goes to that commit alone: a hook that ran
  as the next commit became ready gives no word on it.
- The tests write a transcript with helpers of their own, in `scripts/lib/transcript-testing.ts`, so that
  `scripts/lib/testing.ts` does not change.

### Left over

- The installed plugin runs the old hook until this work is merged and installed: in a session that another session
  started, a work, this one included, is closed from a session of the person's own.
- That the hook gets the message's id in a session of the app is seen in the documentation and in a session of
  `claude -p` alone: it is tried there once the plugin is installed.

### Review

- Round 1, on 8bf38ab: reviewer fail (1 high, 1 medium, 5 low); security-reviewer pass
- Round 2, on 5a5d680: reviewer fail (1 medium); security-reviewer pass
- Round 3, on e8f86f2: reviewer pass (1 low); security-reviewer pass
- Round 4, on 3075791: reviewer pass; security-reviewer pass

What the last round left open, in the reviewers' words:

**security-reviewer**: what it left open is not written here, since anyone can read this repository (`public` in `honsha.json`). Its report is on the machine that made the review, in the plugin's folder inside git's own.

### Verification

- `pnpm check`: passed
- `mkdir -p coverage && node --test --experimental-test-coverage --test-reporter=dot --test-reporter-destination=stdout --test-reporter=lcov --test-reporter-destination=coverage/lcov.info`: passed
- gitleaks: no secret in the work's commits
- coverage: the tests run 100% of the 281 lines that the change adds and the coverage report counts, and the profile asks for 90%

Verified on commit 3075791, 2026-12-11, by `honsha work close`.
