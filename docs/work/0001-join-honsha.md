# 0001 Join the Honsha workflow

- Lane: quick
- Status: closed
- Branch: work/0001-join-honsha
- Backlog: 0004
- Opened: 2026-12-11
- Closed: 2026-12-11

## Intent

The person asked to carry out entry 0004 of the hub's backlog: the plugin's repository joins the workflow, with the
join skill, in a session of theirs. The plugin was installed from `twoends-org/honsha` before this work. The person
approved the profile as it was proposed: language `en`; `verify` as the pipeline runs it, with a coverage report in
LCOV; coverage held at 90; `public` true; the guards, the hooks' templates and the agents as `sensitivePaths`.

## Outcome

### What changed

The plugin's repository has joined: `honsha.json` holds the profile that the person approved, with `verify` as the
pipeline runs it, `pnpm check` and then the tests, which write `coverage/lcov.info` for the coverage of a work's
added lines; `coverage/` is ignored by git. The four documents of `docs/project/` describe the plugin as it is today,
from its code and its README.

### Deviations

none

### Left over

nothing

### Review

None: the quick lane has no review.

### Verification

- `pnpm check`: passed
- `mkdir -p coverage && node --test --experimental-test-coverage --test-reporter=dot --test-reporter-destination=stdout --test-reporter=lcov --test-reporter-destination=coverage/lcov.info`: passed
- gitleaks: no secret in the work's commits
- coverage: the change adds no line that the coverage report counts

Verified on commit 1335322, 2026-12-11, by `honsha work close`.
