# 0021 Judge a safety net on ordinary use, run the checks once before the close, and have the documents say what the code does

- Lane: planned
- Status: closed
- Branch: work/0021-safety-net-and-one-check
- Backlog: 0066
- Opened: 2026-12-13
- Closed: 2026-12-13

## Intent

> Have an agent check all the code written so far, not only that of these works: the whole code of the plugin and of
> the hub, and see whether there was drift, or things we should not have done by the principles of what these two
> applications do. Then take the whole backlog again, redo the analysis, and see which entries are really to be done,
> which are only hypotheses that make no sense now, and which can be merged, with the aim of closing the work in the
> least time.
>
> Approved on 2026-12-13, as block A of the plan that followed: one rule, that a safety net is judged on ordinary use,
> and a way past it built on purpose does not fail a round; the guards leave the sensitive paths; an entry enters the
> backlog only where an ordinary use meets it or the person asks for it. Then: the close reuses the check, the second
> check of the lane goes, `docs/project` and the README say what is true, and the doctor says "cannot tell" where the
> token is no administrator. Entries 0066, 0046, and half of 0037.

## Scope

In:

- `agents/reviewer.md` and `agents/security-reviewer.md` gain one rule: where the project's documents call a part a
  safety net against mistakes, and no boundary, it is judged on ordinary use. A way past it that a line or an input
  built on purpose takes is a low finding for the reviewer and a weak point for the security reviewer, and fails no
  round; a part that lets through, in ordinary use, what it is there to stop is judged as today.
- `honsha.json`: the guards leave `sensitivePaths`: `scripts/hook-edit.ts`, `scripts/hook-shell.ts`,
  `scripts/hook-prompt.ts`, `scripts/hook-schedule.ts`, `scripts/hook-agent.ts`, `scripts/hook-agent-stop.ts`,
  `scripts/lib/gate.ts`, `scripts/lib/hook.ts`, `templates/pre-push` and `templates/commit-msg`. What runs by itself,
  reads secrets and vulnerabilities, runs commands, pushes, or holds the reviewers' instructions stays.
- `skills/work/SKILL.md` and the README: what a work leaves over stays in its file, and becomes an entry of the hub's
  backlog only where an ordinary use meets it or the person asks for it; `--backlog` names the entry as the work's
  trace of it, since the hub no longer reads the works.
- `honsha work check` writes down, with the commit that waits for the person's word, what its checks verified on it,
  and the person's word carries that to the commit that they answered on. `honsha work close` on that commit takes
  it from there, and runs neither the profile's `verify` commands, nor the scans, nor the coverage again. Where an
  assessment's record made the commit ready, which runs no checks, the close runs them as today.
- `loweredLane` goes, from `scripts/lib/project.ts` and from its calls in `scripts/commands/review.ts` and
  `scripts/commands/work.ts`, with its tests. A lane is still never made smaller by `honsha work lane`, and a work
  whose review has begun still cannot move to the quick lane.
- `honsha doctor`: where GitHub answers "not found" for the alerts on vulnerable dependencies and the user of `gh` is
  no administrator of the repository, the line says `unknown`: only an administrator reads that setting, and the
  person looks in the repository's settings.
- Entry 0046: `docs/project/architecture.md`, `docs/project/conventions.md` and `docs/project/data-model.md` say what
  the code does: how `scripts/lib/`, the hooks and the commands import one another as the code holds it, where
  `parseArgs` is used, the records of `scripts/lib/assessment.ts` and the asked mark of a review round. The README
  says how the hook of the person's message tells who wrote it, as the code does, and no longer by a `<`.

Out:

- The guards' code, neither hardened nor simplified: by the person's decision the shell guard stays as it is.
- The notes of scheduled messages, `scripts/hook-schedule.ts` and the refusals tied to the person's word: they wait
  for the live trial of entries 0051 and 0012.
- The run of the checks by `honsha review` before a pack: a round reads a commit that no check has passed yet.
- The hub, which is tidied in its own repository.
- Whether the host's protection binds administrators, the other half of 0037: only an administrator reads it, and the
  person checks it on GitHub.
- The layering of the scripts itself (entry 0041, dropped): the documents say it as it is.
- The run of the evals as a criterion: a reviewer cannot read it from the code. The session runs them once after the
  last change of the agents and the skill, as `docs/project/conventions.md` asks and step 7 of the plan says, and the
  Outcome gives the result. Asked after round 3 whether to move the run out of criterion 1 and into the Outcome, the
  person answered: "Yes, move it."

## Acceptance criteria

1. `agents/reviewer.md` and `agents/security-reviewer.md` hold the rule of the safety net.
2. `honsha.json` names none of the ten paths in `sensitivePaths`, and names the others as before.
3. `skills/work/SKILL.md` says when something left over becomes an entry of the hub's backlog, and that `--backlog`
   is the work's trace of the entry.
4. After `honsha work check` passed on a commit and the person answered, `honsha work close` on that commit runs no
   `verify` command, no scan and no coverage, and writes in Verification the lines of what the check verified, and on
   which commit. A test shows it with a `verify` command that would fail at the close. A commit that an assessment's
   record made ready is closed with the checks run, as the tests of today show.
5. A lane set smaller by hand before the review begins is no longer refused by the check or the review; `honsha work
lane` and a begun review still refuse a smaller lane, as their tests show.
6. `honsha doctor`, where `gh` answers "not found" for the alerts and the user is no administrator, says `unknown` and
   why; where the user is an administrator it says `missing` as today; where the alerts are on, `ok`.
7. `architecture.md`, `conventions.md`, `data-model.md` and the README say what the code does, in the points of the
   Scope.
8. `honsha verify` passes.

## Plan

1. Tests first, each seen to fail for the reason that the change removes: the close that runs no check after the
   check passed (in `scripts/commands/work.test.ts`), the doctor's `unknown` (in `scripts/commands/doctor.test.ts` or
   `scripts/lib/host.test.ts`). The tests of `loweredLane` go with it.
2. `scripts/lib/project.ts`: the file of the awaited commit holds the commit on its first line and, after it, the
   lines of what the check verified; the person's word moves the whole file to the answered one, as it moves the
   commit today; the readers take the first line; a new reader gives the check's lines of the commit answered on, or
   none.
3. `scripts/commands/work.ts`: `examine` is parted into what is fast (the work's file, the documents, what is not
   committed, the review's standing) and the gates; the lines of Verification that the gates give are built in one
   function, which the check writes down and the close writes in the file; the close runs the gates only where no
   lines were written down for the commit.
4. `loweredLane` goes, with its calls.
5. `honsha doctor` asks `gh` for the user's rights on the repository where the alerts are "not found".
6. The rule in the two agents, the ten paths out of `honsha.json`, the two sentences in the skill.
7. `docs/project` and the README; `honsha verify`; the evals once, since the agents and the skill change.

Assumed: a commit names one tree, so what the check ran on is what the close commits on and pushes; the answered file
is written only from a message that the transcript says the person typed, as today.

What could go wrong: a close long after its check takes a result of then, though a scanner's data changed since; the
host's pipeline runs the checks again on the pull request. A file of the awaited commit written by an older version
holds the commit alone: the close then runs the checks, as today. Out of the sensitive paths, a change of a guard is
read for security only in the planned lane, which the person's decision takes. With `loweredLane` gone, a lane set
smaller by hand before the review is not refused, and the check does not show it either, since the lane is a line of
the header and not a section: the plan that the person approved names the lane.

Set aside: reusing the checks of a round of review for the check, where only the work's file changed since (more
state and more cases, for a few minutes); running the scan for secrets again at the close (the same commit gives the
same result); simplifying the shell guard to a small reader (the person decided to leave it as it is).

Approved: Yes, I approve.

## Outcome

### What changed

- `honsha work check` writes down, with the commit that waits for the person's word, the lines of Verification that
  its gates gave, and the word carries them to the commit answered on. `honsha work close` on that commit takes them
  and runs no `verify` command, scan or coverage; after an assessment's record, which writes the commit alone, it runs
  them as before. A check of an open work first drops what waited for the person's word and what they answered, so
  that one that fails leaves the close nothing to take.
- `loweredLane` is gone: a lane set smaller by hand before the review stands, and the check does not show it, since
  the lane is a line of the header; `honsha work lane` and a begun review still refuse one.
- `honsha doctor` asks for the rights of `gh`'s user where GitHub answers "not found" for the alerts, and says
  `unknown` where the user is no administrator.
- The two reviewers judge on ordinary use a part that the project's documents, as they stood before the change, call
  a safety net against mistakes; the ten guards left `sensitivePaths`; the skill and the README say when something
  left over becomes an entry of the hub's backlog, and that `--backlog` is the work's trace of it; `docs/project` and
  the README say what the code does.

### Deviations

- The README's sentence that the hub shows a work beside its entry is corrected with the skill's, since the hub no
  longer reads the works.
- What the new close made untrue was corrected with it: the skill's account of the close, the README's row and
  paragraph on it, and the summary of `honsha work close` in `scripts/cli.ts`; so were the comment on the Backlog line
  in `scripts/commands/work.ts`, the README's account of the doctor, and the doctor's `missing` line, which no longer
  says that the user may not read the setting.
- After round 1, the plan's sentence on the lane was corrected, since the check does not show a lane set smaller by
  hand.
- After round 3, by the person's decision, written under Out, the run of the evals left criterion 1, since a reviewer
  cannot read it from the code: the session ran them once after the last change of the agents, in commit 355d738, and
  all five cases passed.

### Left over

nothing

### Review

- Round 1, on 808087a: reviewer fail (2 medium, 2 low); security-reviewer pass
- Round 2, on 9313ca2: reviewer fail (1 medium, 1 low); security-reviewer pass
- Round 3, on 2c8fb09: reviewer fail (1 low); security-reviewer pass
- Round 4, on 73fddc4: reviewer fail (1 medium, 1 low); security-reviewer pass
- Round 5, on bf6326b: reviewer pass (1 low); security-reviewer pass

What the last round left open, in the reviewers' words:

**reviewer**, findings:

> 1. [low] scripts/commands/doctor.ts:230 — The pack's coverage measure still says no test runs this line. The `gh` call for the user's rights has no seam a test could use, so no test would fail if this branch were dropped or asked the wrong endpoint. The mapping it feeds is tested at `scripts/lib/host.test.ts:42`.

**security-reviewer**: what it left open is not written here, since anyone can read this repository (`public` in `honsha.json`). Its report is on the machine that made the review, in the plugin's folder inside git's own.

### Verification

- `pnpm check`: passed
- `mkdir -p coverage && node --test --experimental-test-coverage --test-reporter=dot --test-reporter-destination=stdout --test-reporter=lcov --test-reporter-destination=coverage/lcov.info`: passed
- gitleaks: no secret in the work's commits
- coverage: the tests run 99% of the 144 lines that the change adds and the coverage report counts, and the profile asks for 90%
- changed since the plan was approved, in commit f466a1e: Scope, Acceptance criteria, Plan

Verified on commit bf6326b, 2026-12-13, by `honsha work close`.
