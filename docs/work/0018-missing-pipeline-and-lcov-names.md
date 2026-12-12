# 0018 Say a tracked pipeline that the working folder lacks as a line of the doctor, and read each SF name whole

- Lane: planned
- Status: closed
- Branch: work/0018-missing-pipeline-and-lcov-names
- Backlog: 0055
- Opened: 2026-12-12
- Closed: 2026-12-12

## Intent

> Go on with the next entries of the backlog: close as many as possible, as fast as possible, in parallel too. This
> work carries out two of them.
>
> Entry 0055: "Left over by the work 0014-tracked-names-as-git-holds-them on 2026-12-12: honsha doctor reads every
> tracked pipeline from disk, and throws ENOENT when one that git tracks is missing from the working folder. Say it as
> a line of the doctor, without stopping."
>
> Entry 0056: "Left over by the work 0014-tracked-names-as-git-holds-them on 2026-12-12: parseLcov trims the name on
> each SF: line, so a file whose name starts or ends with a space is filed under another name."

## Scope

In:

- `doctor` in `scripts/commands/doctor.ts` reads only the tracked pipelines that the working folder holds
  (`existsSync` sorts them before any is read), and passes the names of the others to `pipelineLine`, each through
  `shownName`.
- `pipelineLine` in `scripts/lib/host.ts` takes those names as a third argument, required, and says an `unknown` line
  for each; where no pipeline that was read runs a check and one was not read, it says no `missing` line, since the one
  not read may run it.
- `parseLcov` in `scripts/lib/changed.ts` takes the name after `SF:` as it is written and trims nothing: the split on
  `\r?\n`, as today, takes the carriage return of a report written on Windows.
- The doc comments of both functions.

Out:

- Where the doctor reads a pipeline that is there, the working folder and not git's copy.
- A tracked path that cannot be read for another reason (a folder in its place, no permission), which still stops the
  doctor with Node's error.
- `addedLines`, which keeps a name's spaces already.
- The names in the review pack's `## Files`, which the work of entries 0057 and 0063 corrects.
- `docs/project/` and the README, which stay true.

## Acceptance criteria

1. In a project with `provider: "other"` and `verify: ["mvn verify"]`, whose tracked `.github/workflows/check.yml` is
   removed from the working folder and the removal not committed, `honsha doctor` runs to its end and says
   `unknown  whether .github/workflows/check.yml runs the project's checks: git tracks it, and the working folder does not hold it`,
   and says no `missing  a pipeline on the host` line.
2. With a `.gitlab-ci.yml` that runs `mvn verify` there as well, it says that a pipeline of the repository runs
   `mvn verify`, as today, then the `unknown` line of criterion 1.
3. A missing pipeline whose name git would quote, `.github/workflows/check\x7f.yml`, is named as `shownName` quotes it.
4. With no command in `verify`, no pipeline line is said, as today, whatever is missing.
5. `parseLcov` files `SF: lead.ts` under ` lead.ts` and `SF:src/trail.ts ` under `src/trail.ts `, in a report with LF
   line ends and in one with CRLF.
6. A work that adds 10 lines to ` lead.js`, at the root, with the report running 8 of them, is stopped by
   `honsha work check` at the 90% minimum, which names ` lead.js 9-10`. Today the report's name is trimmed to
   `lead.js`, the gate counts no line of the work, and lets it pass.
7. `honsha verify` passes.

## Plan

1. Tests first: `scripts/lib/host.test.ts` (`pipelineLine` with a name not read: beside a pipeline that runs a check,
   the `ok` line then the `unknown` one; alone, the `unknown` line and no `missing`; with no check, nothing; the calls
   there today pass `[]`); `scripts/commands/doctor.test.ts` (criteria 1 to 3, each file removed with `rmSync` after
   its commit); `scripts/lib/changed.test.ts` (criterion 5); `scripts/commands/measures.test.ts` (criterion 6).
2. `scripts/lib/changed.ts`: no `trim()`, and a comment that says why: a name may begin or end with a space.
3. `scripts/lib/host.ts` and `scripts/commands/doctor.ts` as in Scope, with a comment that a tracked file may be
   missing from the working folder: removed and not committed, or left out by a sparse checkout.
4. `honsha verify`. No evals: no next step that a session reads changes.

What could go wrong: an LCOV writer that put a space after `SF:` would now name no file of the repository; none known
does, and the pack would list the work's files as not in the report, where a reviewer sees them. A name that ends in a
carriage return cannot be told from a CRLF line end; git quotes such a name, and it stays out of the report. Windows
drops a space at the end of a file's name, so the unit test of `parseLcov` alone holds a trailing space.

Set aside: reading every pipeline from git's index, which never misses a file but changes what the doctor reads of
every pipeline and is more than the entry asks; a line for each other error of reading, which no one has met.

Approved: Yes, I approve everything: the eight works of the wave, with their lanes, plans and recommended choices, in two steps.

## Outcome

### What changed

- `honsha doctor` reads only the tracked pipelines that the working folder holds. One that git tracks and the folder
  lacks, removed and not committed or left out by a sparse checkout, is said in an `unknown` line, by its name as
  `shownName` shows it: git tracks it, and the working folder does not hold it. The doctor runs to its end. Where no pipeline that was read runs a check, such a pipeline keeps the `missing` line from
  being said, since it may run one; where the profile names no check, nothing is said, as before.
- `parseLcov` takes the name after `SF:` as it is written, so a file whose name starts or ends with a space is filed
  under its own name: the coverage gate now counts the lines that a work adds to ` lead.js`, and stops it under the
  minimum.
- A lesson of `windows`: a name that ends with a space reaches git on Windows only from a blob, so the gate's test
  names a file that starts with one.

### Deviations

- After the approval, a line break of criterion 1 moved, so that prettier keeps its code on one line: no word changed.

### Left over

nothing

### Review

- Round 1, on 9aa39aa: reviewer pass (1 low); security-reviewer pass

What the last round left open, in the reviewers' words:

**reviewer**, findings:

> 1. [low] scripts/commands/doctor.test.ts:346 — One test holds criteria 1 to 4 across three projects and four separate behaviours. Card Code 14 asks for one behaviour per test. As written, if the criterion 1 assertion fails, criteria 2 to 4 never run and are not reported, so a failure points at a single cause when there could be several.

**security-reviewer**: what it left open is not written here, since anyone can read this repository (`public` in `honsha.json`). Its report is on the machine that made the review, in the plugin's folder inside git's own.

### Verification

- `pnpm check`: passed
- `mkdir -p coverage && node --test --experimental-test-coverage --test-reporter=dot --test-reporter-destination=stdout --test-reporter=lcov --test-reporter-destination=coverage/lcov.info`: passed
- gitleaks: no secret in the work's commits
- coverage: the tests run 100% of the 25 lines that the change adds and the coverage report counts, and the profile asks for 90%
- changed since the plan was approved, in commit 11d2699: Acceptance criteria

Verified on commit 9aa39aa, 2026-12-12, by `honsha work close`.
