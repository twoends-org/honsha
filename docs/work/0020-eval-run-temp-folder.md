# 0020 Give each run of pnpm evals a temporary folder of its own, and remove that folder alone

- Lane: standard
- Status: closed
- Branch: work/0020-eval-run-temp-folder
- Backlog: 0054
- Opened: 2026-12-12
- Closed: 2026-12-12

## Intent

> Go on with the next entries of the backlog: close as many as possible, as fast as possible, in parallel too. This
> work carries out one of them.
>
> - Entry 0054: "Seen in the wave of works 0008-0014 on 2026-12-12: scripts/dev-evals.ts deletes every claude-eval-*
>   sandbox that appears while it runs, so two eval runs at the same time, from two worktrees, can delete each other's
>   sandboxes. Delete only the sandboxes that this run made."

## Scope

In:

- `scripts/dev-evals.ts` gives the run a folder of its own, made new in the system's temporary folder as
  `honsha-evals-<random>`, names it to `claude plugin eval` as the temporary folder through `TMPDIR`, `TEMP` and `TMP`
  of the child's environment, and removes it whole as the run ends.
- `sandboxes()`, the list taken before the run and the removal of what appeared since go.
- With `--keep-temp` the folder stays and the run says where it is.
- A module of its own, `scripts/dev-evals-folder.ts`, makes the folder and the child's environment, so that a test can
  import it, which it cannot do with `dev-evals.ts`, since that starts `claude` as it loads.
- The header comment of `dev-evals.ts`, and the README's sentence on how the run cleans up.
- Why: `claude plugin eval` makes each sandbox in its own process's temporary folder and says where only in its report,
  after the run; no option of the command is known to name that folder. The child's temporary folder is the one thing
  that the script can set, and a folder that the run made is its own by construction.

Out:

- The copy of the plugin, `.evals-plugin/`, which is one for each worktree already.
- The report in `evals/results/`.
- The bash of Git for Windows put first on the path.
- The options passed on to `claude plugin eval`.
- Two runs at once in one worktree, which share the copy and the report and are not the entry's.

## Acceptance criteria

1. `pnpm evals` gives `claude plugin eval` a folder made new for the run in the system's temporary folder: `TMPDIR`,
   `TEMP` and `TMP` of the child name it, a variable of one of those names in another case, which Windows reads as the
   same, is replaced, and the rest of the environment is as before.
2. Two runs are given two folders.
3. As the run ends, that folder is removed whole, the sandboxes in it too; the script no longer lists the system's
   temporary folder, and removes nothing else there, a `claude-eval-*` of another run included.
4. With `--keep-temp` the folder stays, and the run prints `honsha: the sandboxes are kept in <folder>`.
5. A trial, one case run once, shows each `tracePath` of the report inside the run's folder, and the folder gone after
   the run.
6. The README says that each run has a temporary folder of its own, removed as the run ends.
7. `honsha verify` passes.

## Plan

1. Tests first: `scripts/dev-evals-folder.test.ts`, in a parent folder of the test's own (`temporaryFolder`): the
   folder is new, empty and in the parent; the environment names it in the three variables; a `temp` or a `Tmp` is
   replaced; another variable is kept, and the environment given is left as it was; two calls give two folders.
2. `scripts/dev-evals-folder.ts`, then `scripts/dev-evals.ts` as in Scope, with a comment on why the folder is the
   run's own and why the three variables (Node.js and the shells read `TMPDIR` on Linux and macOS, `TEMP` and `TMP` on
   Windows, where Git's bash maps `/tmp` to `TEMP`).
3. The README's sentence on the clean-up.
4. The trial of criterion 5: `pnpm evals --case lane-first --runs 1 --ablation none`; the report's `tracePath`s read,
   and the system's temporary folder looked at. What it shows goes in the work's Outcome, and in a lesson of
   `docs/lessons/trial.md` where it teaches one.
5. `honsha verify`.

What could go wrong: `claude` may take the sandboxes' folder from somewhere else (it knows a `CLAUDE_CODE_TMPDIR` of its
own): they would then be made in the shared folder and left there, a leak and never the removal of another run's; the
trial shows it, and that variable would be set too. A sandbox's path grows by about twenty signs, and on Windows a case
has failed on long paths before; the trial shows it. A run stopped by hand leaves its folder behind, and no other run
touches it.

Set aside: removing the folder of each `tracePath` that the report names (it hangs on the form of the report, and finds
nothing where a run stops before its report); a lock that lets one run go at a time (it takes away the parallel runs
that the entry keeps); wrapping `dev-evals.ts` in a function to test it in place (every line would be an added line
that no test runs).

Approved: Yes, I approve everything: the eight works of the wave, with their lanes, plans and recommended choices, in two steps.

## Outcome

### What changed

- `pnpm evals` makes a folder new for each run, `honsha-evals-<random>` in the system's temporary folder
  (`scripts/dev-evals-folder.ts`), names it to `claude plugin eval` as `TMPDIR`, `TEMP` and `TMP`, with any of those
  names in another case taken away, and removes it whole as the run ends; with `--keep-temp` it stays, and the run
  prints `honsha: the sandboxes are kept in <folder>`. The script no longer lists the system's temporary folder, and
  removes nothing else there.
- The README says that each run has a temporary folder of its own, removed as the run ends.
- The trial of criterion 5, `pnpm evals --case lane-first --runs 1 --ablation none`, passed the case. While it ran, the
  run's folder held the sandbox `claude-eval-<id>`, a `claude-eval-auth-<id>` and a `claude` folder, and the shared
  temporary folder held no `claude-eval-*`. The report's one `tracePath` is inside the run's folder: Windows names it
  in the long form of the path that `os.tmpdir()` gives in its short 8.3 form, the same folder. After the run neither
  the run's folder nor any `claude-eval-*` was left. `CLAUDE_CODE_TMPDIR` did not need to be set.

### Deviations

none

### Left over

- A run stopped by hand leaves its `honsha-evals-*` folder in the temporary folder, as the plan foresaw; no other run
  touches it.

### Review

- Round 1, on ffcc23f: reviewer pass

The last round left nothing open.

### Verification

- `pnpm check`: passed
- `mkdir -p coverage && node --test --experimental-test-coverage --test-reporter=dot --test-reporter-destination=stdout --test-reporter=lcov --test-reporter-destination=coverage/lcov.info`: passed
- gitleaks: no secret in the work's commits
- coverage: the tests run 100% of the 30 lines that the change adds and the coverage report counts, and the profile asks for 90%

Verified on commit ffcc23f, 2026-12-12, by `honsha work close`.
