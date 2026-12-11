# 0003 Keep what opening an assessment says, and lay its reports out as formatters do

- Lane: planned
- Status: closed
- Branch: work/0003-assess-log-and-layout
- Backlog: 0042
- Opened: 2026-12-11
- Closed: 2026-12-12

## Intent

Entry 0042 of the hub's backlog:

> Medium finding of the quality assessment of 2026-12-11: openAssessment in scripts/commands/assess.ts gives workNew a log that discards everything, the warning that origin did not answer included, and the pack then says that it read the tip of the default branch. Forward every line but the two that openAssessment prints itself.

Entry 0047 of the hub's backlog:

> In the plugin's first assessment the quality report failed prettier --check, which the project's verify runs, for two missing blank lines before lists in the agent's text, and a commit by hand had to add them. The record gives the reports a form that a Markdown formatter keeps as it is, so that no assessment needs a commit of its own to pass the checks.

## Scope

In:

- `scripts/commands/assess.ts`: `openAssessment` passes on what `workNew` prints when it opens the assessment's work.
  The two lines that it printed itself, `created` and `switched to`, are the same as `workNew`'s, so it prints them no
  more and lets `workNew`'s through. It drops one line alone: the last one of `workNew`, which says to write the
  Intent, which an assessment writes itself.
- `scripts/lib/assessment.ts`: the report lays the assessor's sections out as Markdown formatters agree to, with no
  formatter of the project: one blank line between blocks, none at the end of a line.
- Their tests.

Out:

- `scripts/commands/work.ts` and what `workNew` prints: they stay as they are.
- The pack's line on the commit that is assessed, "the tip of `main` when the assessment began": the warning now
  reaches the session that starts the assessors, and the line stays.
- What formatters do not agree on: the marks of emphasis (`*` or `_`), the padding of tables, the character of a
  fence (`~~~` or three backticks), the character of a list's bullet (`-`, `*` or `+`). The record leaves it as the
  assessor wrote it, and so it leaves a fence that the answer does not close, a tab after the mark of a list, and a
  list nested with less indent than its item's text.
- The instructions of the assessors in `agents/`: the record lays out what they answer, whatever they write.
- The reading of `meta.json` (entry 0044 of the backlog), and the reviewers' text that a work's file receives.

## Acceptance criteria

1. Where origin does not answer, `honsha assess` says so as `honsha work new` does: its output holds
   `warning  origin did not answer, so main may be behind it`.
2. Every other line that opening the work prints reaches the session once, in the order in which it is printed: the
   work's file, its branch, the default branch brought up to its host, the lessons. The line that says to write the
   Intent does not.
3. In the report, the assessor's sections are laid out as follows, outside a fenced block:
   - a line that opens a list at the start of the line, after a line of text that is not in a list, has a blank line
     before it, and so has one whose mark is of another kind than the list's above (`-`, `*`, `+`, `1.`, `1)`);
   - a line of text at the start of the line that follows a line of a list directly has a blank line before it, and
     is a paragraph of its own;
   - a heading, and a fenced block that starts at the start of the line, have a blank line before and after them;
   - no two blank lines follow each other, there is none before the first line or after the last, and no line ends
     with a space or a tab.
4. A fenced block, at any indent, keeps its lines and its blank lines, and loses only the spaces at the end of its
   lines, as formatters take them out there too. The words of every line are kept, and so is a list nested in an
   item right under the item's text, with the indent of that text.
5. A report that `honsha assess record` writes from an answer with the two defects of the first quality assessment
   passes `prettier --check` with this project's settings, with no commit by hand.

## Plan

Topics that bear on this work: a command's output is an interface that a session reads (`honsha assess`), and a
model's answer is input that the record shapes (cards Code and Security).

1. For 0042, write first a test in `scripts/commands/assess.test.ts`: a project whose profile names a host and that
   has no `origin`; `assess` prints the warning, then `created` and `switched to` once each, and no line that opens
   with `Next:`. See it fail on the missing warning. Then `openAssessment` gives `workNew` a log that passes every line
   on but one that opens with `Next:`, and prints its two lines no more. The test of the first output stays as it is.
   Commit: `fix(assessment): pass on what opening the assessment's work says`.
2. For 0047, write first the tests in `scripts/lib/assessment.test.ts`, through `renderReport`: an answer whose
   Summary holds a list right after a line of text, as the first quality report did; a line of text right after a
   list; a heading and a fence without blank lines around them; two blank lines; spaces at the end of lines; a fence
   whose content has all of these and keeps all but the spaces; a list nested in a tight item, which is kept. See them
   fail. Then a function of `scripts/lib/assessment.ts` lays the text out line by line, with a state of three facts:
   inside a fence (and its mark), inside a list (and the kind of its mark), and whether a blank line is owed.
   `renderReport` applies it to the assessor's sections, before it takes the repository's folder out of them. Commit:
   `fix(assessment): lay the reports out as formatters agree to`.
3. Correct what the change makes untrue in `docs/project/` and in the skill `assessment`, if anything.
4. Try it live in a temporary repository: `honsha assess` with an `origin` that does not answer, then
   `honsha assess record` with answers laid out as the first assessment's were, then `prettier --check` on the reports.
5. `honsha verify`, then the review.

Assumptions:

- Formatters agree on where blocks begin and end, and on one blank line between them. Checked with prettier 3.10.2,
  this project's: it changes each of the cases above, and a prototype of the layout, outside the repository, gave on
  twenty-four texts, the first quality report with its two defects among them, what prettier keeps as it is, but for
  the cases that the Scope leaves out.
- An assessor writes each item on one line, as the first ones did and as the form shows. A long item that it wraps
  with no indent would be cut in two by the layout: its second line becomes a paragraph after the list.
- The line that `workNew` ends with is the only one that opens with `Next:`.

What could go wrong:

- A line that the layout takes for the start of a list or a heading, and that a formatter reads otherwise: the rules
  follow CommonMark's marks (`-`, `*`, `+`, a number of up to nine digits with `.` or `)`, then a space; `#` to
  `######` then a space).
- A rule that changes what the report says: only blank lines are added and removed, and spaces at the end of lines;
  a test compares the words of every line before and after.
- An answer that holds what the rules leave out, such as `*emphasis*` or a list nested with two spaces under `1.`,
  still fails prettier: that is the limit that the Scope names.
- A long answer: the layout is one pass over the lines, with no pattern that can backtrack.

Considered and set aside:

- Running the project's formatter from the record: the plugin would depend on a project's tools.
- Asking the assessors in `agents/` for the layout: the first assessor already wrote a list inside an item, which the
  form rules out; the record can do it whatever they write.
- Refusing an answer that is not laid out, and having the agent answer again: a round of the agent for what the record
  does itself. The parts of the answer that decide something, its commit, its sections and its findings, are still
  read and refused as before; the layout changes no word.
- Putting the sections in a fence, or between a formatter's comments that tell it to leave them: the report would be
  read as code, or held to one formatter.
- Choosing the marks of emphasis: prettier and mdformat take opposite ones, so either choice holds the report to one.
- A test that runs prettier: it would hold the plugin's tests to the project's formatter. The tests state the layout,
  and the live trial runs prettier once.
- For 0042, keeping `openAssessment`'s two lines and dropping `workNew`'s: the lessons would then come before the
  work's file and branch.

Approved: "I approve" (2026-12-11)

## Outcome

### What changed

- `honsha assess` passes on what opening its work prints: the warning that origin did not answer, the default branch
  brought up to its host, the work's file and branch, the lessons. It leaves out the next step of a work of its own.
- `honsha assess record` lays the assessor's sections out as formatters agree to: a blank line around a list, a
  heading and a fenced block, never two together, no space at the end of a line. Every word stays on its line.
- A lesson of the project, `trial`: a live trial runs the change from the working folder, since `honsha` on the path
  is the plugin as it was installed.
- Tried live in a temporary repository whose `origin` does not answer, with a lesson of the topic `assessment`:
  `assess quality` printed the warning, the work's file and branch and the lesson, with no `Next:` line; then
  `assess record`, from an answer with the two defects of the plugin's first quality report, committed a report that
  `prettier --check` keeps as it is.

### Deviations

- The Scope's limits name the character of a list's bullet too: the trial showed that prettier writes its own, as it
  does the mark of emphasis.
- `openAssessment` passes a blank line of `workNew`'s on only before a line that follows it, and `assess` writes one
  before the scans: the one before the next step that is left out stood beside the one before the agents to start,
  and the scans followed the lessons with none.
- The evals were not run: what `honsha assess` tells the session to do next is the same, and no case of `evals/`
  runs an assessment.

### Left over

- What the reviewers leave open is quoted in a work's file as they wrote it, and is not laid out: a list right after a
  line of text there would fail the same check.

### Review

- Round 1, on ab5c795: reviewer fail (2 medium, 2 low); security-reviewer pass
- Round 2, on d6cf1d0: reviewer pass (1 low); security-reviewer pass
- Round 3, on eaaec18: reviewer pass; security-reviewer pass

What the last round left open, in the reviewers' words:

**security-reviewer**: what it left open is not written here, since anyone can read this repository (`public` in `honsha.json`). Its report is on the machine that made the review, in the plugin's folder inside git's own.

### Verification

- `pnpm check`: passed
- `mkdir -p coverage && node --test --experimental-test-coverage --test-reporter=dot --test-reporter-destination=stdout --test-reporter=lcov --test-reporter-destination=coverage/lcov.info`: passed
- gitleaks: no secret in the work's commits
- coverage: the tests run 100% of the 100 lines that the change adds and the coverage report counts, and the profile asks for 90%
- changed since the plan was approved, in commit 1ecb869: Scope

Verified on commit eaaec18, 2026-12-12, by `honsha work close`.
