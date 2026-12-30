# 0002 Ask no yes before the push for a reworded plan or a weak point

- Lane: planned
- Status: closed
- Branch: work/0002-no-yes-for-rewording
- Reference: entry 0017
- Opened: 2026-12-30T14:02+01:00
- Closed: 2026-12-30T14:40+01:00
- Development: 0h 36m

## Intent

Once a plan is approved, the session is to open the pull request with no second yes: the merge is the person's. That is
the rule already, with exceptions that turned out too wide. On the day that it was published they had the session stop in
each of the three works that reached that point: for a few words changed in the plan, for changes that the person had
approved in the meantime, and for small points of the security. The person wants that stop gone.

What must hold at the end, with `flow` on:

- What changed in the work's text since its plan was approved no longer has the session wait before the push.
  `honsha work check` still prints those lines, and the session shows them in the message that says that the pull request
  is open and waits for the merge.
- What keeps the scope stays as it is: a correction that needs the Scope or the criteria rewritten to fit it goes to the
  person before it is made, whatever the reviewer says of it. That is where they decide, and not at the push.
- For the security, in a repository that anyone can read, or of which nothing says who can, the session waits before the
  push only where the change corrects a hole that the default branch has now, and that somebody else could use against
  those who run that version. It does not wait for what the work brought in and corrected itself, for a weak point, for one
  that the person accepted already, nor for a known vulnerability of a dependency.
- The other cases stay: the change holds or answers what others wrote; no scanner read all the commits that the push
  sends; the work's file holds, or the close would write there, what a review found of the security in its words.
- The lines that the check prints say this in few words, so that a session that finds none of the cases goes on at once and
  asks nothing.

## Scope

In:

- what `honsha work check` prints once the work can be closed, with its tests
- the skill `honsha:work`, where it says when a session goes back to the person after the plan is approved
- the documents and the comments that this makes untrue

Out:

- `.claude/rules/plugin.md`: what it says of a work that is closed once the person is there to merge holds for the same
  holes, and its words are the same in each plugin
- what the reviewers read: the pack still shows them what changed since the approval, and less asked with no decision of the
  person's is still a finding
- what the close writes in the work's file, which names the sections that changed since the approval
- a raise of the lane, whose plan is approved again as today
- a round of the review that passed: it stands where the work's text changes after it, as today

## Acceptance criteria

1. Where what the work asks changed since its plan was approved and no other case holds, `honsha work check` prints the lines
   that changed and has the session close the work at once, whoever can read the repository. It tells the session to show
   those lines in the message that says that the change waits for the merge.
2. Where anyone can read the repository, or nothing says who can, the line on the security names only a hole that the
   default branch has now and that somebody else could use against the project or whoever runs that version. It says that
   what the work brought in itself, a weak point, one that the person accepted and nothing opened again, and a known
   vulnerability of a dependency are none. The person decided on 2026-12-30 that the line names the project too, and that
   what was accepted counts as such only until something opens it again.
3. The other cases wait for a yes as before: others' words, commits that no scanner read, and what a review found of the
   security in the work's file or written there by the close.
4. The skill `honsha:work` says that a change of the work's text is no reason to wait before the push, and that a correction
   that needs the Scope or a criterion rewritten goes to the person before it is made.
5. No document and no comment of the plugin says that a session waits before the push because what the work asks changed.

## Plan

1. `modules/flow/close.test.ts` and `modules/review/review-record.test.ts` first, seen to fail: a changed text closes at once
   in each kind of repository, with its lines to show; the line on the hole says what is one and what is none; the other
   cases still stop, also beside a changed text.
2. `modules/flow/close.ts`: what changed is no longer among the cases that wait. One line, the same with a host and without,
   has the session show the changed lines in its last message. The line on the hole is written again as criterion 2 says.
3. The skill `honsha:work`. Section 4: the plan is approved again before the work does something else than it says, and not
   for words alone. Section 6: a correction that needs the Scope or a criterion rewritten goes to the person first. Section
   7: the changed lines are no case that waits, and are shown in the last message.
4. `docs/project/architecture.md` and step 6 of "What happens when you ask" in `README.md`; the comments of `close.ts` and
   `modules/review/standing.ts` that rest on the earlier rule. `docs/reference.md`, `docs/hosts.md` and the
   summaries in `modules/flow/module.ts` send to the cases that the check names: they are read again, and changed only where
   untrue.

Assumed: whether a change corrects such a hole stays the session's to judge, by the line that the check prints, since no
file may say it. Where it cannot tell, it still asks.

What could go wrong: a session could narrow a criterion after the round that passed, and nobody would read that before the
push. The skill has it ask first, and the person sees the lines beside the pull request, before they merge.

Set aside: a new round of the review wherever the text changes after one that passed, which would cost a round for a few
words; and a check that tells a reworded line from one that asks for less, which no command can judge.

Of `honsha topics`: an interface that others call, since sessions follow the lines of the check. `docs/programs.md` names none
of them as a form that programs read.

Trials: none with a model. `evals/` has no case that reaches the close, and each run is paid for.

Writes: modules/flow/close.ts, modules/flow/close.test.ts, modules/flow/module.ts, modules/flow/skills/work/SKILL.md, modules/review/review-record.test.ts, modules/review/standing.ts, docs/project/architecture.md, docs/reference.md, docs/hosts.md, README.md

Approved: the person approved this plan as it is, and that a round of the review that passed stands where the work's text changes after it (2026-12-30)

## Outcome

### What changed

What changed in the work's text since its plan was approved no longer has a session wait before the push: `honsha work check`
prints those lines, and has the session show them in the message that says that the change waits for the merge. For the
security a session waits, where anyone may read the repository, only for a hole that the default branch has now and that
somebody else could use against the project or whoever runs that version. The other cases wait as before. The skill has a
session go to the person before a correction rewrites the Scope or a criterion.

`modules/flow/module.ts`, `docs/reference.md` and `docs/hosts.md` were read again and stay as they were: they send to the
cases that the check names.

### Deviations

none

### Left over

nothing

### Review

- Round 1, on 72592ba: reviewer pass (3 low); security-reviewer pass; the checks failed
- Round 2, on 3aefc6e: reviewer fail (1 medium, 2 low); security-reviewer pass
- Round 3, on 4973a1b: reviewer pass; security-reviewer pass

What the last round left open, in the reviewers' words:

**security-reviewer**: what it left open is not written here, since anyone can read this repository (`public` in `honsha.json`, or in the one merged before it). Its report is kept on the machine that ended the change, in the plugin's folder inside git's own: `review/0002-no-yes-for-rewording/security-reviewer-report.md`.

### Verification

- gitleaks: no secret in the change's commits
- `pnpm check`: passed
- `node dev/linux.ts`: passed
- `node --test --test-reporter=dot "**/*.windows.test.ts"`: passed
- `verify` took 1m 52s, on the machine that ran it
- coverage: the tests run 100% of the 14 lines that the change adds and the coverage report counts, and the profile asks for 90%; not in the coverage report, which names other files of their kind: `modules/flow/close.test.ts`, `modules/review/review-record.test.ts`
- changed since the plan was approved, in commit a33c930: Acceptance criteria

Verified on commit 4973a1b by `honsha work check`, and closed on 2026-12-30 by `honsha work close`.
