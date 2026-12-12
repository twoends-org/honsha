# 0011 Keep strong as the one level of the agents until a second level has an agent

- Lane: planned
- Status: closed
- Branch: work/0011-strong-level-alone
- Backlog: 0045
- Opened: 2026-12-12
- Closed: 2026-12-12

## Intent

> Close as many entries of the backlog as possible, as fast as possible, in parallel too. This work carries out entry
> 0045: scripts/lib/levels.ts has light, standard and strong, every agent is strong, and setting light or standard
> succeeds and changes nothing; keep strong alone until a second level has an agent, or refuse a level that no agent
> uses.

## Scope

In:

- `LEVELS` in `scripts/lib/levels.ts` becomes `["strong"]`; `parseLevels` reads `light` and `standard`, kept as a
  private list of retired names, as nothing.
- `honsha levels` prints the `strong` line alone; `set` and `unset` of another name are refused.
- The usage in `scripts/cli.ts`.
- `settingLine` and `unsaid` in `scripts/commands/levels.ts` lose the level parameter, and `scripts/commands/doctor.ts`
  calls it so.

Out:

- The file's name and form.
- The `<level>` argument of the commands, kept for a later level.
- `AGENT_LEVEL`; the README, which names `strong` alone; `hook-agent.ts`.

## Acceptance criteria

1. `honsha levels` prints the `strong` line alone, then its closing line.
2. `honsha levels set` or `unset` with `light` or `standard` is refused with
   `"light" is no level: the levels are strong`, and nothing is written.
3. A `levels.json` that holds `light` or `standard` beside `strong` is read without error: the reviewer starts with
   strong's model and effort, the doctor's line is unchanged, and the next `honsha levels set strong …` writes the file
   without the retired names.
4. `honsha help` shows `levels set strong model|effort <name>` and `levels unset strong model|effort`.
5. `honsha verify` passes.

## Plan

1. Tests first: `scripts/lib/levels.test.ts` (`parseLevels` of the three keeps `strong` alone; the refusal names the
   one level); `scripts/commands/levels.test.ts` (`levelsSet("light", …)` throws; `levels` has no light or standard
   line; a file that held `light` is written again without it); `scripts/hook-agent.test.ts` (a file holding `light`
   and `strong` gives strong's model; this passes today and guards the compatibility).
2. The code as in Scope, with a comment that a second level comes with the first agent that needs it.
3. `honsha verify`. No evals: no next step that a session reads changes.

What could go wrong: a `light` written by hand is now read as nothing; the comment says so.

Set aside: keeping three names and refusing a level that no agent uses (two names that mean nothing would stay).

Approved: Yes, I approve everything: the seven works of the wave, with their lanes, plans and recommended choices.

## Outcome

### What changed

- `LEVELS` in `scripts/lib/levels.ts` is `["strong"]`, with a comment that a second level comes with the first agent
  that needs it. `parseLevels` skips `light` and `standard`, a private set of retired names, whatever they hold, so a
  file written before reads without error and the next `honsha levels set` writes it without them.
- `honsha levels` prints the `strong` line alone, then its closing line; `set` and `unset` of `light`, `standard` or
  any other name are refused with `"<name>" is no level: the levels are strong`, before the file is read or written.
- `settingLine` and `unsaid` in `scripts/commands/levels.ts` take no level: an unsaid effort is always the agents' own.
  `scripts/commands/doctor.ts` calls `settingLine(setting)`; its line is unchanged.
- The usage of `levels set` and `levels unset` in `scripts/cli.ts` names `strong` alone. No test reads the help text;
  a live trial with the branch's `scripts/start.mjs` and a temporary home showed both lines, the refusals with nothing
  written, and a file holding `light` and `standard` read and written again without them.
- `scripts/hook-agent.test.ts` guards that a file holding `light` and `standard` beside `strong` starts the reviewer on
  strong's model.

### Deviations

none

### Left over

nothing

### Review

- Round 1, on 5670ac7: reviewer pass (1 low); security-reviewer pass

What the last round left open, in the reviewers' words:

**reviewer**, findings:

> 1. [low] scripts/cli.ts:217 — The help text for `levels set` and `levels unset` (lines 217 and 232) is criterion 4, but no test reads it: scripts/start.test.ts:50-52 checks only the opening of `help`. If a later edit brought back `light|standard`, help would offer names that the command refuses. The refusal would at least name the one level, so the harm stays small.

**security-reviewer**: what it left open is not written here, since anyone can read this repository (`public` in `honsha.json`). Its report is on the machine that made the review, in the plugin's folder inside git's own.

### Verification

- `pnpm check`: passed
- `mkdir -p coverage && node --test --experimental-test-coverage --test-reporter=dot --test-reporter-destination=stdout --test-reporter=lcov --test-reporter-destination=coverage/lcov.info`: passed
- gitleaks: no secret in the work's commits
- coverage: the tests run 100% of the 24 lines that the change adds and the coverage report counts, and the profile asks for 90%
- changed since the plan was approved, in commit 5cb007a: Acceptance criteria

Verified on commit 5670ac7, 2026-12-12, by `honsha work close`.
