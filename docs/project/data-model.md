# Data model

## Key facts

- **Storage**: files alone, no database: in the repository of a project that has joined, in git's own folder of its
  clone, and in `.honsha/` in the person's home. The plugin owns the shape of each.
- **Definitions**: the types and parsers of `scripts/lib/`: `profile.ts`, `work.ts`, `lessons.ts`, `review.ts`,
  `assessment.ts`, `levels.ts`, `hub.ts`, the files of the person's word in `project.ts`, and the record of the
  sessions' transcripts in `sessions.ts`; the record of an
  assessment in `scripts/commands/assess.ts`; the forms in `templates/`.

## Entities

**Profile**: `honsha.json` at the root of a project; every key optional, an unknown one refused. The README lists
the keys and their defaults.

**Work**: `docs/work/<number>-<slug>.md`, committed with its change.

| Field               | Type                           | Note                                                          |
| ------------------- | ------------------------------ | ------------------------------------------------------------- |
| number, slug, title | text                           | the number counts up across the project's works               |
| Lane                | `quick`, `standard`, `planned` | made larger by a command; never quick after a round           |
| Status              | `open`, `closed`               | `honsha work close` and `honsha work reopen` change it        |
| Branch              | text                           | `work/<number>-<slug>`                                        |
| Backlog             | number, optional               | the entry of the hub's backlog that the work carries out      |
| Opened              | moment                         | the machine's clock and its offset; a day before moments      |
| Closed              | moment                         | written by `honsha work close`, taken away by a reopening     |
| Reopened            | moment                         | written by `honsha work reopen`, taken away by the next close |
| Development         | `<hours>h <minutes>m`          | written by the close: how long the development took           |
| sections            | Markdown                       | Intent, Scope, criteria, Plan with `Approved:`, and Outcome   |

A moment is the day and the minute on the machine's clock, with its offset: `2026-12-15T10:32+01:00`. The development
runs from `Opened` to when the commit that the person answered on became ready for them, by `honsha work check` that
passed or by the record of an assessment; a reopened work adds the stretch from `Reopened` to what the close before counted, so the time that it
lay closed is not counted. Where a stretch has no known start or end, as in a work opened before moments, or ends
before it starts, as after the clock was set back, the close writes no `Development`.

**Lesson**: a `## ` heading and three fields, `Symptom`, `Cause`, `Do`, of 300 characters at most; a topic is one
file of ten lessons at most. A project's in `docs/lessons/<topic>.md`, the machine's in `.honsha/lessons/` in the
person's home, the hub's in its repository's `lessons/<topic>.md`.

**Review round**: in git's own folder, under the work. Its number, the commit that it read, the base that it read the
change from, the reviewers that it called, the mark of what the work's file asked when the pack was built (`asked`, a
hash of its Intent, Scope, Acceptance criteria and Plan as written), and each reviewer's report as the agent gave it:
`pass` or `fail`, the commit that it says it read, the count of findings by severity (`critical`, `high`, `medium`,
`low`), and whether it names a grave hole that was there before the change. A round that has not passed stands for
the same change only while the work's file asks what the mark says: where it asks something else, as after the person
decided about a finding, `honsha review` builds a new round; one whose record holds no mark stands on its change.

A work's base is the commit where its branch leaves the default branch, or leaves `origin`'s as the last fetch left
it, where that holds the local one and is ahead of it: `workBase` in `scripts/lib/project.ts`, which fetches nothing.
`honsha review`, `honsha work check` and `honsha work close` each take it once, and every gate and choice of theirs
reads the change from it. A round stands for a commit where it read the same change from the same base, with every
reviewer that the change calls for now; one whose record holds no base, built before rounds kept it, stands on its
change alone.

A round whose record (`meta.json`) cannot be read, or is not as the plugin writes it, stops every command that reads
the rounds, with the file's path and the way out: its folder holds the reports recorded in it, and goes only on the
person's word; `honsha review` then builds the round again.

A reviewer's answer is kept as its agent ends, the first for a round, which a later one does not replace, until it is
recorded: by `honsha review record`, or by `honsha review`, which records what is kept for the last round before it
decides anything. An answer, kept or recorded, is never erased: a round that holds a report is never built again, and
the next takes the next number; one that holds no answer gives its number to the next. The one exception is a narrow
race, which the work that made this rule took: an agent that ends while `honsha review` runs keeps its answer in the
last round's folder, and where that round held no answer, the new round is built in its folder and the answer is lost
with it. A round counts once among those failed since the person last wrote, when its first report that fails it is
recorded.

**Pull request's text**: `pull-request/<work>.md` in the plugin's folder in git's own, a worktree's own in a worktree.
A line that names the work's file by its path from the root, then the file's `## Outcome` as the close committed it.
`honsha work close` writes it again at each run where the profile names a host, for the command that it prints.

**Assessment report**: `docs/security/assessment.md` and `docs/quality/assessment.md`, committed. Its first lines say
when it was made (`- Assessed:`), the commit assessed (`- Commit:`), the work that made it (`- Work:`) and the count of
findings by severity (`- Findings:`): `lastAssessment` in `scripts/lib/assessment.ts` reads them, and a report whose
date is no day of the calendar counts as none. Where the profile says `public`, the committed security report counts
its findings, and the whole one stays in the folder of git that every worktree shares,
`assessment/<work>/<kind>-report.md` in the plugin's folder.

**Assessment's record**: `assessment/<work>/meta.json` in the plugin's folder in git's own: the work, the commit
assessed, the kinds and what the scanners said, beside each kind's pack and the answer kept as its agent ends. It goes
through `readRecord`, as a round's does.

**The person's word**: in the plugin's folder in git's own, the commit that waits for it, written by `honsha work
check` that passes and by the record of an assessment, and the commit that they answered on, written from their
message alone. Each file holds the commit on its first line and, after it, the lines of `Verification` that the
check's gates gave on it, which the person's word carries with the commit; the record of an assessment runs no gate
and writes the commit alone, and the close then runs the gates. A check of an open work takes both files away before
it examines anything, so that one that fails leaves the close nothing to take. A message of the person's that another
session relays answers the commit that waits where it came after the commit became ready, as the time of the file
that waits for the word says, and the rounds that failed alone where it came after the last of them, as the time of
their count says; one that came after the rounds but before the commit became ready sets the count back and closes
nothing. Why the newest relay is not the word, its message unread yet included, is kept beside them until a word of
the person's is taken, the next wait or the close. Their word makes of the file that waits the file of the commit
answered by a rename, which keeps its time: the close reads there when the development ended.

**The sessions' transcripts**: in the plugin's folder that every worktree of a clone shares, one file a session, named
by the platform's id of it, that holds the absolute path of its transcript. The hook of a message writes it, and
`honsha relay` reads it; the newest twenty are kept.

**Machine settings**: in `.honsha/` in the person's home, each a file of one JSON object: `hub.json` (the hub's
folder) and `levels.json` (the model and the effort of each level of the agents).

## Relationships

- A work has one branch and, in the standard and planned lanes, one or more review rounds.
- A work may name one entry of the hub's backlog; the plugin writes the number and reads nothing of the hub for it.
- A project reads its own lessons, the machine's and the hub's; it writes only its own and the machine's.

## Invariants

- A file of a project other than the work's own is edited only on a work's branch, and in the standard and planned
  lanes only once the plan carries the person's approval: the edit gate, `scripts/lib/gate.ts`.
- A work closes only when the last round passed on the change that is closed, read from the same base, `verify`
  passes, no secret is in its commits, and the person wrote after the check passed: `honsha work close`,
  `scripts/commands/work.ts`.
- A topic of lessons holds ten lessons at most and a field 300 characters: `scripts/lib/lessons.ts`.
- The person's word is a message that the session's transcript says a person typed, noted by a hook as it came, or
  one that a message of another session relays and that that session's transcript says a person typed after the
  moment that it answers, naming the work: `scripts/lib/project.ts`, `scripts/lib/transcript.ts`. It is written by the hooks and the commands alone: the shell
  guard refuses a line that names its files.
