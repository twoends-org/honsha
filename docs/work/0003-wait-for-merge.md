# 0003 Follow a pull request until it is merged, and correct what fails on it

- Lane: planned
- Status: closed
- Branch: work/0003-wait-for-merge
- Reference: entry 0019
- Opened: 2026-12-30T15:25+01:00
- Closed: 2026-12-30T15:47+01:00
- Development: 0h 22m

## Intent

Seven works went from a plan to a merge on 2026-12-30, and three things of the flow did not go as the person wants them.
This work makes the first two of the corrections, and the work that follows it the third.

1. **The session learns by itself that the person merged.** In five of the seven works the person had to write that the
   merge was done: the close says what to run once they merged, and nothing says how the session is to know. Five sessions
   tried `gh event listen`, which the guard refused; three gave up, and two wrote a loop of their own. What must hold: once
   the pull request is open, the close gives the session one command to run in the background, which ends when the pull
   request is merged, or closed with no merge, and says which. Merged, the session runs `honsha work clear` and tells the
   person. Closed with no merge, it tells them and clears nothing. Until then it ends its turn and asks nothing. The wait has
   an end of its own, and says then what to do; it goes on after an answer of the host that fails; and it asks the host
   seldom enough to weigh nothing. Where the guard refuses `gh event listen`, the refusal names this command: that command
   of gh makes a subscription on the host, so letting it through is no part of this. Where there is no host, all stays as it
   is.
2. **A pipeline that failed is corrected with no word of the person's.** Twice a check failed on the host after the close,
   and the session, which had the correction, waited for a yes to open the work again. What must hold: where a check of the
   pull request of a closed work fails, the session opens the work again, corrects it, has it reviewed, and closes it again,
   which brings the same pull request up to date, with no yes, as long as the correction stays inside the approved plan, its
   Scope and its criteria. It tells the person what failed and what changed. Else it asks before it corrects. The cases in
   which a close waits for the person hold here too, and so does what is said of the words of others: a comment on the pull
   request is none of this.

The person decided on 2026-12-30 that the wait ends also where a check of the pull request failed, so that a session learns
of it without the help of the app that it runs in; that the wait ends by itself after a day; and that a watch on the pull
requests, which the conventions kept from being proposed again, is wanted now.

## Scope

In:

- `honsha work wait`, and the lines of `honsha work close` that give it
- what a host is asked for it: how the pull request of a branch stands, and which of a commit's checks failed
- the refusal of `gh event listen`
- what the skill `honsha:work` and the commands say of a check that failed after the close
- the documents and the comments that this makes untrue

Out:

- the stop at the third round of a review that fails in a row, which is the work that follows
- a project with no host, or with one that the plugin does not know: the person says there when they merged, as today
- a limit on how often the same work is opened again for a check that fails: nothing sets one
- the cases in which a close waits for the person, which stay as they are
- the person's own instructions outside this repository, which they change once this is merged

## Acceptance criteria

1. Where the profile names a host that the plugin knows, `honsha work close` tells the session, after the lines that open
   the pull request, to run `honsha work wait` in the background, to end its turn and to ask nobody whether the change was
   merged. With no such host its lines are those of today.
2. `honsha work wait` ends when the pull request of the work's branch is merged, and has the session run `honsha work clear`
   and tell the person; and when it is closed with no merge, and has the session tell the person and clear nothing. It says
   which of the two it is.
3. It ends too where a check failed on the pull request's last commit and none runs any more, and names the checks that
   failed. A failure that it told once on a commit does not end a later wait on the same commit.
4. It asks the host once a minute in the first hour and every five minutes after, and ends by itself after 24 hours, in which
   the time that the machine slept does not count: it then says that the change still waits, and what to do.
5. An answer of the host that fails does not end it, and only an hour with no answer does, with the reason. Where the branch
   has no pull request for five minutes it ends, and says to open one.
6. A work that is still open, a host that the plugin does not know and a second wait on the same work are each refused, with
   what to do.
7. The refusal of `gh event listen` names `honsha work wait` where the module `flow` is on. Where it is off the command is
   refused as any other that is not on the list.
8. The skill `honsha:work` and what the wait prints say that a check that failed is corrected with no yes, by opening the work
   again, where the correction stays inside the approved plan, its Scope and its criteria; that the session asks first
   where it does not; that it tells the person what failed and what changed; that it opens nothing again where the cause is
   not in the change; and that a comment on the pull request is no such case.
9. No document and no comment of the plugin says that a closed work is opened again only for what the person asks, or that a
   watch on the pull requests is not to be proposed.

## Plan

1. The contract of a host (`base/module.ts`) takes two questions more: `pullRequest(branch)`, the last one opened from a
   branch, as open, merged or closed with its last commit, or none; and `failedChecks(commit)`, the names of those that
   failed once none runs. `modules/github/` answers both by `gh api`, as its other questions, and `docs/hosts.md` says them.
2. `modules/flow/wait.ts`, with its tests written first and seen to fail, against a host that the test makes: each outcome,
   the pace, the failing answers, the end. The pause that the review has already moves to the base, where both take it. The
   clock counts the pauses asked for, and not the time gone by, so that a machine that slept through the night goes on.
3. `honsha work close` gives the command. Two files in the plugin's folder inside git's own: the number of the process that
   waits, and the commit whose failure was told.
4. A module may say by which command a change is followed on the host (`follows` in the contract), and the refusal of the
   host's program names it: no line of the base or of `github` names a command of `flow`.
5. The skill, section 7; `honsha work reopen` and the refusal of an edit on a closed work, which speak of the person's asking
   alone; the line on the first assessment, which waits for the person to say that they merged.
6. `docs/project/` (architecture, data model, conventions), `docs/reference.md`, `docs/hosts.md`, `README.md` and the map of
   the page.

Assumed: Claude Code wakes a session when a command that it runs in the background ends. GitHub's answers were read on the
pull request of the work 0002: `pulls?head=` gives one that was merged also once its branch is gone.

What could go wrong: where the app or the machine is turned off the wait goes with it, and the person says that they merged,
as today. A check that never ends keeps a failure of the others from being told until the wait ends. A check that fails for
ever has the session open the work more than once, and nothing here limits that.

Set aside: `gh event listen`, a subscription on the host; a loop that the session writes, which each wrote in its own way;
the words of `gh pr checks`, which are for a person to read; a wait with no end, which nobody would know of.

Of `honsha topics`: a call that can fail or be slow, which has a limit and goes on after a failure; an interface that others
call, the contract of a host, which a module outside this repository would have to follow; what others wrote, since the name
of a check is shown as data.

Trials: `honsha work wait` of this checkout on the pull request of this work, by the session, once it is open. None with a
model: `evals/` has no case that reaches the close, and each run is paid for.

### Works that follow

- **Stop at the third round of a review that fails in a row** (planned). The command that records the round says to stop, and
  the next is not built in the same run; the session tells the person how many failed, what still fails and how much the
  change grew beside its plan, and puts three ways to them with the one that it recommends: a smaller work, with what goes
  out of it, going on as it is, or giving it up. Until they answer nothing is pushed, and what is committed stays; their
  answer begins the count anew. The skill `honsha:upkeep`, whose corrections stop by themselves at that round, and the
  command do not contradict each other. It opens again what the conventions say of a limit of rounds.

Writes: base/, modules/flow/, modules/github/, modules/review/, modules/upkeep/, dev/hosts.test.ts, docs/hosts.md, docs/reference.md, docs/project/, docs/lessons/, README.md, site/path.json

Approved: the person approved the division into two works and this plan (2026-12-30)

## Outcome

### What changed

Where the plugin knows the host, `honsha work close` has the session run `honsha work wait` in the background and end its
turn. The command ends once the person merged the pull request or closed it, or once a check of it failed and none runs any
more, and says what the session does then; after a day, or an hour with no answer of the host, it ends by itself. A check that
failed is corrected with no yes, inside the approved plan. The refusal of `gh event listen` names the command.

Tried on GitHub, read only: the two questions, on the pull request of the work 0002, which is merged and whose branch is
gone, and on a branch that has none. The wait itself is tried on this work's own pull request, once it is open.

### Deviations

none

### Left over

nothing

### Review

- Round 1, on 385efc1: reviewer fail (2 medium, 3 low); security-reviewer pass (3 low)
- Round 2, on bce2694: reviewer fail (1 medium, 2 low); security-reviewer pass (3 low)
- Round 3, on eb25c17: reviewer pass (1 low); security-reviewer pass (4 low)

What the last round left open, in the reviewers' words:

**reviewer**, findings:

> 1. [low] modules/upkeep/due.ts:133 — The second half of the condition, that a module that is on has `follows`, can never be false. `after` is called by the close of `flow` alone (`modules/flow/close.ts:219`), a command of a module that is off is refused (`base/cli.ts:35`), and `flow` always declares `follows` (`modules/flow/module.ts:44`). No test can reach the other case through a command, and a reader is led to look for one. `hostOf(profile) !== null` alone gives the same result, as `modules/flow/close.ts:223` already decides it.

**security-reviewer**: what it left open is not written here, since anyone can read this repository (`public` in `honsha.json`, or in the one merged before it). Its report is kept on the machine that ended the change, in the plugin's folder inside git's own: `review/0003-wait-for-merge/security-reviewer-report.md`.

### Verification

- gitleaks: no secret in the change's commits
- `pnpm check`: passed
- `node dev/linux.ts`: passed
- `node --test --test-reporter=dot "**/*.windows.test.ts"`: passed
- `verify` took 1m 57s, on the machine that ran it
- coverage: the tests run 100% of the 275 lines that the change adds and the coverage report counts, and the profile asks for 90%; not in the coverage report, which names other files of their kind: `base/hook-shell.test.ts`, `base/host-testing.ts`, `base/module.ts`, `dev/hosts.test.ts`, `modules/flow/close.test.ts`, `modules/flow/edits.test.ts`, `modules/flow/reopen.test.ts`, `modules/flow/wait.test.ts`, `modules/github/pull-requests.test.ts`, `modules/review/on-host.test.ts`, `modules/security/project.test.ts`

Verified on commit eb25c17 by `honsha work check`, and closed on 2026-12-30 by `honsha work close`.
