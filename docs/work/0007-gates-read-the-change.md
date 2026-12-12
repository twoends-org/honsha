# 0007 The gates read the change themselves, and the close lays out what the reviewers leave open

- Lane: planned
- Status: closed
- Branch: work/0007-gates-read-the-change
- Backlog: 0048
- Opened: 2026-12-12
- Closed: 2026-12-12

## Intent

> Asked by the person on 2026-12-12: carry out entries 0048 and 0050 of the hub's backlog in one work, with the gates
> working out the changed files themselves rather than the callers handing them a list.
>
> 0048: Weak point that the security reviewer of the work on entry 0040 left open, and that was there before it:
> passGates() in scripts/commands/gates.ts takes the list of changed files from its caller, and skips the dependency
> scan without a word when the list is empty. Both callers turn an unknown base into an empty list; neither reaches
> that today, since both stop first on a missing base. One function for every gate makes it easier for a future caller
> to skip the scan unseen.
>
> 0050: Left over by the work on entries 0042 and 0047, as its session reported on 2026-12-11. The record of an
> assessment now lays out the text of the assessor as Markdown formatters do: a blank line before and after a list, a
> heading and a code block, never two blank lines in a row, no space at the end of a line. The close copies into the
> file of the work what the reviewers left open as they wrote it, so a list right after a line of text there fails the
> same format check (prettier --check, which the verify of the plugin runs). Give those lines the same layout.

## Scope

In:

- `passGates()` in `scripts/commands/gates.ts` takes the work and the commit that its branch starts from, and works
  out the files that the change touches from that commit itself. `review()` and the close no longer hand it a list.
- One function, in `scripts/commands/gates.ts`, that gives the files that a change touches from a commit that is
  known, and so never "unknown". `changedPaths()` in `scripts/commands/review.ts` finds the commit and then uses it,
  and so does `review()` for the choice of its reviewers.
- `laidOut()` moves from `scripts/lib/assessment.ts` to a module of its own in `scripts/lib/`, as it is.
  `reviewSection()` in `scripts/lib/review.ts` lays out with it what each reviewer left open, before it quotes it; a
  blank line inside the quote is `>`.
- The tests of all three, and the lines of `docs/project/` that the change makes untrue.

Out:

- `changedPaths()` still gives null where the branch shares no commit with the default branch: there
  `reviewStanding()` says that the base is missing, as it does now.
- What the dependency scan does once it runs, and which files name dependencies: unchanged.
- A change that touches no file outside `docs/work/` still passes the gates with no scan of the dependencies: there
  the list is empty because the gates read that it is.
- What Markdown formatters disagree on, such as the mark of emphasis, stays as the reviewer wrote it, as it does in an
  assessment's report. The security reviewer's report of a repository that anyone can read stays out of the work's
  file, as now.

## Acceptance criteria

1. `passGates()` takes no list of changed files: it works them out from the commit that it is given, so no caller can
   make the dependency scan skip by handing it an empty or a wrong list.
2. Where the change touches a file that names dependencies, the gates scan them, in the review and in the close; where
   it touches none, they skip the scan, as now.
3. Neither the review nor the close turns a base that it cannot find into an empty list of changed files.
4. In the work's `Review` section, a list that a reviewer wrote right after a line of text has a blank quoted line
   (`>`) before it, and the section that such a report gives passes `prettier --check`.
5. The reviewers' words stay as they wrote them: only blank lines and the ends of lines change.
6. `laidOut()` is one function, used by an assessment's report and by the work's `Review` section; an assessment's
   report comes out as before.

## Plan

Steps, each a commit of its own, the test first where a behaviour changes:

1. Move `laidOut()`, with the patterns and the helper that it needs, from `scripts/lib/assessment.ts` to
   `scripts/lib/markdown.ts`, exported; `assessment.ts` imports it. No behaviour changes: the tests of the assessments
   pass as they are (criterion 6).
2. 0050: a test of `reviewSection()` with a reviewer's finding that is a line of text and then a list, which expects
   `>` between them; see it fail on the quote as it is. Then `reviewSection()` lays out each part with `laidOut()`
   before it quotes it, and a blank line becomes `>`. A second test: a part with no defect comes out word for word as
   now (criteria 4 and 5).
3. 0048: a function `changedSince(root, base, head)` in `gates.ts`, holding what `changedPaths()` does after it found
   the commit, the profile's file left out where the branch joins the workflow. `passGates()` takes `{ work, base }`
   and calls it at `HEAD`; `changedPaths()` and `review()` call it too, so the gates and the choice of the reviewers
   read one list. The test first: the gates, given a base and a branch that changes a lockfile, run the scan, in the
   review's step and in the close's; it fails on the old interface, where `paths` comes from the caller. The tests that
   build a change by hand lose `paths`. The `?? []` of the two callers goes (criteria 1 to 3).
4. `honsha verify` as I go. A live check of criterion 4 before the review: the section that `reviewSection()` gives for
   such a report, written to a file in the scratchpad, through `prettier --check`.
5. `docs/project/`: correct what the change makes untrue, if anything; today no line names these functions.

What it assumes:

- The review and the close pass the gates at `HEAD`, with the base that they found: the review stops before them where
  there is none, and the close's `mustGit(merge-base)` throws.
- An empty list is a real answer: a work that changes only its own file touches nothing that the gates read.
- `laidOut()` keeps every word on its line, as its tests already hold, so it can lay out a reviewer's lines too.

What could go wrong:

- `gates.ts` importing `review.ts` would make a cycle, since `review.ts` imports `gates.ts`: so the function lives in
  `gates.ts`, and `review.ts` imports it.
- The two lists drifting apart, the reviewers chosen on one and the gates on another: one function gives both.
- A quote that the layout breaks, such as a fence that a reviewer opened and did not close: `laidOut()` already leaves
  the lines of an open fence as they are, and the quote marks each line.

Considered and set aside:

- The callers working out a list that cannot be null and handing it to the gates (design B, which the person passed
  over): the gates would still trust what they are given.
- The gates refusing an empty list: an empty list is a real answer for a work that changes only its own file.
- Running prettier itself in the close: the plugin does not depend on a project's formatter.

Approved: Approved.

## Outcome

### What changed

- `passGates()` takes the work and its base alone, and reads from the base the files that the change touches, with
  `changedSince()` in `scripts/commands/gates.ts`. The review and the close hand it no list, and neither falls back to
  an empty one: where the default branch gives no base, each stops before the gates.
- `changedSince()` reads the names through `mustGitNames()`, a new function of `scripts/lib/git.ts` that ends them by
  NUL and trims none, so that a name holding a space at its start, a double quote, a backslash or a control character
  still matches the patterns of the dependency files and of the sensitive paths.
- `sensitiveReasons()` shows such a name quoted, with its control characters escaped, where the pack and the terminal
  name it.
- `laidOut()` moved to `scripts/lib/markdown.ts`. The assessment and the review's section of the work's file both use
  it, so what a reviewer leaves open is quoted as formatters agree to, and a lone carriage return ends a line there.
- Two lessons in `docs/lessons/git.md`: how to read names from git, and how to commit such a name in a test on Windows.

### Deviations

- The plan moved `laidOut()` as it was. In round 1, a lone carriage return was shown to let text out of a quote, so it
  now ends a line too.
- Reading the names with `-z`, the function that lists them, and the quoting of a shown name are beyond the plan. Each
  answers a point of a round: round 1's finding 1, round 2's first pack, and round 1's weak point on the trimmed first
  name. Each has a test that failed without it.

### Left over

- `scripts/commands/assess.ts` and `scripts/commands/doctor.ts` still read `git ls-files` without `-z`. Where a name
  needs quoting, git quotes it, so it matches no pattern there. Since this work, the assessment's pack also shows such
  a name quoted twice (round 2, the reviewer's finding 1).

### Review

- Round 1, on a5a0740: reviewer pass; security-reviewer pass (1 medium)
- Round 2, on 2b15ac0: reviewer pass (1 low); security-reviewer pass

What the last round left open, in the reviewers' words:

**reviewer**, findings:

> 1. [low] scripts/commands/assess.ts:209 — This round also changes `sensitiveReasons` for every caller, so it goes past the plan, though the change is tested and corrects what the security reviewer raised in round 1. It now quotes any name that holds `"`, `\` or a control character (scripts/lib/review.ts:81, :110). The assessment's security pack still builds its `tracked` list from `ls-files` without `-z`, so git has already quoted such a name. The pack then shows it quoted twice, and the anchored patterns still miss it. The new lesson's Do (docs/lessons/git.md:13) says to read names with `mustGitNames` wherever a name is matched against a pattern, and this caller still does not. It is outside the work's scope and only touches odd names, but it is the one place left with the hole that round 1 found.

**security-reviewer**: what it left open is not written here, since anyone can read this repository (`public` in `honsha.json`). Its report is on the machine that made the review, in the plugin's folder inside git's own.

### Verification

- `pnpm check`: passed
- `mkdir -p coverage && node --test --experimental-test-coverage --test-reporter=dot --test-reporter-destination=stdout --test-reporter=lcov --test-reporter-destination=coverage/lcov.info`: passed
- gitleaks: no secret in the work's commits
- coverage: the tests run 100% of the 163 lines that the change adds and the coverage report counts, and the profile asks for 90%

Verified on commit 88eadad, 2026-12-12, by `honsha work close`.
