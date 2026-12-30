# 0004 Stop at the third round of a review that fails in a row

- Lane: planned
- Status: closed
- Branch: work/0004-stop-at-third-failed-round
- Reference: entry 0019
- Opened: 2026-12-30T15:53+01:00
- Closed: 2026-12-30T16:23+01:00
- Development: 0h 26m

## Intent

Third of the three corrections of the entry; the first two went out with work 0003.

A work on a point of low severity took eight rounds of review and more than a thousand lines, and held another work up for
over an hour. The session asked twice to change the plan, and never said that the work could be made smaller. The skill says
that the rounds are the session's to run, however many they are.

At the third round in a row that fails, the command that records it says to stop. The session tells the person how many
rounds failed, what still fails, and how much the work grew beside its plan, and puts three ways to them with the one that it
recommends: a smaller work, with what goes out of it; going on as it is; or giving it up. Until they answer nothing is
pushed, and what is committed stays. Their answer begins the count anew. The skill `honsha:upkeep` has a limit of its own at
the third failed round: the two are not to say different things where both hold.

## Scope

In:

- What the commands of the review say and do at each third round in a row that fails.
- The skills `honsha:work` and `honsha:upkeep`, and the documents that say how many rounds there are.
- Which pull request `honsha work wait` follows: one whose branch is in this repository.
- A condition in `modules/upkeep/due.ts` that can never be false, left over from work 0003.

Out:

- A proof that the person answered, and a key of the profile for the number of rounds.
- What makes a round pass or fail, and what the reviewers are given.

## Acceptance criteria

1. The command that records the third failed round in a row says to stop: to correct nothing more and to push nothing, that
   what is committed stays, and that the person is asked. `honsha review record`, `honsha review checks` and `honsha review`
   each say it where they are the one that completes that round.
2. What it prints gives how many rounds failed in a row, and how many files and lines the change had in the first of these
   rounds and has in the last. It asks the session for what still fails and for how the change stands beside its plan.
3. It names the three ways, a smaller change with what goes out of it, going on as it is, and giving it up, and asks for the
   one that the session recommends.
4. Where `honsha review` itself records that round, it builds no other in the same run. Run again, once the person answered,
   it builds the next one.
5. The count begins anew: the fourth and the fifth failed round in a row do not stop, and the sixth does. A round that passes
   begins it anew too.
6. Before the third, a failed round says what it said before.
7. The skill `honsha:work` says that the rounds are the session's to run up to that stop, and what to do there. The skill
   `honsha:upkeep` says that at the stop its own rule holds and nobody is asked, since the person's yes to its proposal
   answered already, and what the commands print leaves room for that.
8. No document, skill or competence says any more that the rounds have no limit, or that a limit is not to be proposed.
9. `honsha work wait` passes over a pull request whose branch is in another repository, and follows the last one whose branch
   is in this one.

## Plan

1. `modules/review/rounds.ts`: `sayBeforeNext` stops where the failed rounds in a row are a multiple of `RETHINK_AFTER`
   (renamed for what it now does), and gives back that it did, so that `honsha review` ends there. No state is kept: the
   next round is the sign that the person answered. `whatNext` says the stop in place of "correct, then run again". The look
   at the approach, which the third round asks for today, becomes the ground of what the session recommends.
2. The size of the change comes from git, between the base and the head of each of the two rounds, on the paths that the
   round read. The files outside `Writes:` are for the session to compare, since the module `review` does not know the plan.
3. The texts of the review name no work and no command of `flow`, which may be off. The skill `honsha:work` says what each way
   is there: for a smaller work, the Scope, the criteria and the plan written again and approved again; to give up, the file
   and the branch stay where they are until the person says otherwise.
4. `modules/github/pull-requests.ts` asks for the last pull requests of the branch, and takes the first one whose head is in
   this repository.
5. The skill `honsha:upkeep`, the README, `docs/reference.md`, `docs/project/architecture.md`, the line on a limit of rounds in
   `docs/project/conventions.md`, the competence of the module and `site/path.json`.

Each behaviour has a test that fails without it, in `review-rounds.test.ts`, `plain.test.ts` and `pull-requests.test.ts`;
the test that holds that rounds have no limit is rewritten.

Bears on it (`honsha topics`): an interface that others call, since what the commands print is what a session follows. A call
that can fail, for the question to the host, which keeps its answers of today.

What could go wrong: a session goes on without asking. Nothing can prove the person's answer, which the conventions set aside
already, so the command says it and ends, and the skill says it too. Only a trial with a model shows how a session follows
it: none is planned, since it is a paid run.

Set aside: a refusal of the fourth round until a command says that the person answered, which would prove nothing more and
add a command; a number of rounds in the profile, which no project asked for.

Writes: modules/review/, modules/flow/skills/work/SKILL.md, modules/upkeep/skills/upkeep/SKILL.md, modules/upkeep/due.ts, modules/github/pull-requests.ts, modules/github/pull-requests.test.ts, docs/project/architecture.md, docs/project/conventions.md, docs/reference.md, docs/hosts.md, README.md, site/path.json

Approved: the plan as it is written, on 2026-12-30

## Outcome

### What changed

At each third round of a review that fails in a row, the command that completes it says to stop and to ask the person, with
how many rounds failed, how big the change was in the first of them and is in the last, and the three ways to put to them.
`honsha review`, where it is the one that records that round, builds no other in the same run. Run again after the answer it
reads the next one, and the next stop is three failed rounds later. Until then the other commands of the review, and the
check before the close, say that the person answers first.

The skill `honsha:work` says what each of the three ways is for a work, and `honsha:upkeep` that nobody is asked at the stop
of one of its corrections.

`honsha work wait` follows the last pull request whose branch is in this repository, and passes over those of copies. It was
run on GitHub, reading alone, on the branch of work 0003 and on one that has none.

How a session follows the stop was not tried with a model.

### Deviations

none

### Left over

nothing

### Review

- Round 1, on 1702c3a: reviewer fail (3 medium, 4 low); security-reviewer fail (1 medium)
- Round 2, on 622df9c: reviewer pass (1 low); security-reviewer pass; the checks failed
- Round 3, on f3b48e1: reviewer pass (1 low); security-reviewer pass

What the last round left open, in the reviewers' words:

**reviewer**, findings:

> 1. [low] modules/review/rounds.ts:479 — the new clause has the session write the person's decision into what is asked of the change also where they go on "as it is", a way that asks for nothing different. `modules/flow/skills/work/SKILL.md:110` says there only to correct, commit and run `honsha review`, so the two texts differ on that way. A session that follows the command puts "go on" in the work's Scope: the reviewers read it, the close shows it as changed since the approval, and `modules/review/rounds.ts:320` then builds a round though nothing was corrected. Asking for it only where the decision changes what is asked would do.

### Verification

- gitleaks: no secret in the change's commits
- `pnpm check`: passed
- `node dev/linux.ts`: passed
- `node --test --test-reporter=dot "**/*.windows.test.ts"`: passed
- `verify` took 1m 51s, on the machine that ran it
- coverage: the tests run 100% of the 97 lines that the change adds and the coverage report counts, and the profile asks for 90%; not in the coverage report, which names other files of their kind: `modules/github/pull-requests.test.ts`, `modules/review/plain.test.ts`, `modules/review/review-checks.test.ts`, `modules/review/review-rounds.test.ts`

Verified on commit f3b48e1 by `honsha work check`, and closed on 2026-12-30 by `honsha work close`.
