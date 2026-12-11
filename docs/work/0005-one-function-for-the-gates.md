# 0005 One function for the gates of a review and a close

- Lane: planned
- Status: closed
- Branch: work/0005-one-function-for-the-gates
- Backlog: 0040
- Opened: 2026-12-11
- Closed: 2026-12-12

## Intent

> Medium finding of the quality assessment of 2026-12-11: the four gates (verify, secrets, dependencies, coverage)
> run in review() in scripts/commands/review.ts and in examine() in scripts/commands/work.ts, already in different
> orders and with failures reported differently. Move them into one function that both call.

And entry 0043 of the hub's backlog, in the same work:

> Low finding of the quality assessment of 2026-12-11: in scripts/lib/verify.ts, when sh cannot start, result.error
> is never read, and the person sees the command failed with an empty log. Print its message and write it to
> verify.log.

## Scope

In:

- A new file, `scripts/commands/gates.ts`, beside `measures.ts` and `scans.ts`, whose functions it calls: one
  function runs the four gates of a work's change, in one order, stops at the first that fails, and says so in one
  form. `review()` and `examine()` call it, and run no gate of their own.
- The advice that follows a coverage under the minimum, "Add the tests first", moves from `review()` into the problem
  that `workCoverage()` in `scripts/commands/measures.ts` gives, so that the review and the close say the same.
- In `honsha work check` and `honsha work close`, a secret leaves the list of what is missing: the gates find it, and
  they run once nothing is missing, as the project's checks already do.
- `runVerify()` in `scripts/lib/verify.ts`: where the shell cannot start, the message of its error is written to
  `verify.log` and shown under the command that failed. An optional parameter gives it another shell, for the test.
- The tests of these, and the existing tests whose expected messages change with them.

Out:

- Moving the function, `measures.ts` and `scans.ts` into `scripts/lib/`: entry 0041's, as the person decided. The
  function imports nothing new across the layers.
- What entries 0035, 0036, 0038 and 0044 change in the same files: which commands of `verify` run unasked, the scan of
  the close's own commit, what a review leaves out of the change, how a round's `meta.json` is read.
- What each gate checks and what it lets through: a gate's own message is unchanged, apart from the advice that moves.
- `scripts/commands/verify.ts`: `honsha verify` shows what `runVerify()` shows, and needs no change.
- `docs/project/architecture.md` says that `scripts/commands/` holds one file for each command, which `measures.ts`
  and `scans.ts` make untrue already: entry 0046 corrects what `docs/project/` says of the layers.

## Acceptance criteria

1. One function runs the four gates (secrets, dependencies, the project's checks, coverage); `review()` and
   `examine()` call it, and neither runs a gate of its own.
2. `honsha review`, `honsha work check` and `honsha work close` run the gates in this one order: secrets,
   dependencies, the project's checks, coverage. The first that fails stops the rest. A test shows the order for the
   review and for the check.
3. A gate that fails stops `honsha review` with "the change cannot be reviewed yet: " and the check and the close with
   "the work cannot be closed yet: ", followed by the same words for the same failure. A test shows it for the review
   and for the check.
4. A secret in the work's commits stops the check as a gate that failed, in the quick lane too, and its value is
   printed nowhere.
5. Where the shell of `verify` cannot start, the message of its error is shown under the command that failed and is
   in `verify.log`. A test that fails without the change shows it.
6. `honsha verify` passes.

## Plan

Topics that bear on it: code that has to change is refactored first, in a commit that changes no behaviour, and here
that cannot be done, since any one order changes the order of one of the two callers: the move and its change of
behaviour go in one commit, after a test that fails on the two orders of today. The card of code holds the errors
(what failed, and what the reader can do); the card of security holds that no scanner is silenced, which the move
must keep: every gate still runs in every lane, the quick one included.

Steps, each a commit with its test written first and seen to fail:

1. `fix(verify)`: a test in `scripts/lib/verify.test.ts` runs `runVerify()` with a shell that does not exist and
   expects the error's message (`ENOENT` and the shell's name) under the failed command and in the log. Then, where
   `spawnSync` gives `result.error`, `runVerify()` appends `the shell did not start: <its message>` to the log, and the
   lines that it already shows from the log show it. The parameter `shell` is optional, and `shellOn()` stays the
   default, found where it is found today.
2. `refactor(review)`: a test file `scripts/commands/gates.test.ts` states, for `honsha review` and for
   `honsha work check`, the order of the lines of the gates that pass, and the error of a gate that fails, with the
   dependencies' scan given by the test (as `scans.test.ts` does). Then `scripts/commands/gates.ts`:
   `passGates(project, step, { work, base, paths }, log, scan?)`, where `step` is `"review"` or `"close"` and gives
   the words before the colon. It runs `workSecrets`, `workDependencies`, `verifyAfresh`, `workCoverage`, throws at
   the first problem, logs the line of each that passes, and returns what each found, for the pack and for the
   verification. `review()` and `examine()` call it in place of their own lines; `workCoverage()` takes the advice.
   The tests whose expected messages change are updated in this commit.
3. `honsha verify`, then the review.

Assumed: the callers compute the base and the changed paths, as they do today, and pass them in: `changedPaths()` is
in `review.ts`, which imports `gates.ts`, and the other way round would make a cycle. Secrets come first because a
secret stops everything at once and is quick to find; the dependencies next, for the same reasons; the checks before
the coverage, which reads the report that they write.

What could go wrong:

- A check that finds both a missing part of the work's file and a secret now names the secret only once nothing else
  is missing. In the standard and planned lanes the review has found it before; in the quick lane the next check finds
  it. This is the change of behaviour that the move brings, and the criteria state it.
- A test that expects the old words could be changed to pass and lose what it states: each keeps its behaviour, and
  only the words before the colon, or the advice, change.
- The message of a spawn error differs between Windows and Linux: the test matches only `ENOENT` and the shell's name.

Considered and set aside:

- The function in `scripts/lib/`, with `measures.ts` and `scans.ts` moved there: part of entry 0041, which the person
  left to it.
- Returning the problem for each caller to throw: a caller could forget it. The function throws.
- Running all four and naming every failure: coverage means nothing when the checks fail, and both commands stop at the
  first today.
- Keeping the secret in the check's list of what is missing as well: one gate would have two homes.

Approved: Approved.

## Outcome

### What changed

- `scripts/commands/gates.ts` holds `passGates()`, which `honsha review`, `honsha work check` and `honsha work close`
  call: secrets, dependencies, the project's checks, coverage, in that order, stopping at the first that fails with
  "the change cannot be reviewed yet: " or "the work cannot be closed yet: " and the same words after it.
- In the check and the close, a secret is a gate that fails, and no longer an item of what is missing.
- Under the coverage's minimum, the close too says "Add the tests first".
- Where the shell of `verify` cannot start, the message of its error is in `verify.log` and shown under the command
  that failed.
- A lesson of the project: the `honsha` on the path is the installed plugin, which judges a work on the plugin with
  the commands as they were.
- The evals ran once for each case, since what a command says when a gate fails changed: the five passed.

### Deviations

- The Scope says that a gate's own message is unchanged apart from the advice that moves. The project's checks had
  one message in each step, and the two differed, so they became one: "the project's checks fail on this commit.
  Correct the change until they pass".

### Left over

nothing

### Review

- Round 1, on b41e76b: reviewer pass (3 low); security-reviewer pass
- Round 2, on 9c7ea33: reviewer pass; security-reviewer pass

What the last round left open, in the reviewers' words:

**security-reviewer**: what it left open is not written here, since anyone can read this repository (`public` in `honsha.json`). Its report is on the machine that made the review, in the plugin's folder inside git's own.

### Verification

- `pnpm check`: passed
- `mkdir -p coverage && node --test --experimental-test-coverage --test-reporter=dot --test-reporter-destination=stdout --test-reporter=lcov --test-reporter-destination=coverage/lcov.info`: passed
- gitleaks: no secret in the work's commits
- coverage: the tests run 100% of the 80 lines that the change adds and the coverage report counts, and the profile asks for 90%

Verified on commit 9c7ea33, 2026-12-12, by `honsha work close`.
