# 0001 Join the Honsha workflow

- Lane: quick
- Status: open
- Branch: work/0001-join-honsha
- Backlog: 0004
- Opened: 2026-12-11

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

<written by `honsha work close`>

### Verification

<written by `honsha work close`>
