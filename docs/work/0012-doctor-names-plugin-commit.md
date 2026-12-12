# 0012 honsha doctor names the commit of the plugin that runs, and where it runs from

- Lane: planned
- Status: closed
- Branch: work/0012-doctor-names-plugin-commit
- Backlog: 0021
- Opened: 2026-12-12
- Closed: 2026-12-12

## Intent

> Close as many entries of the backlog as possible, as fast as possible, in parallel too. This work carries out entry
> 0021: neither the start context nor honsha doctor names which version of the plugin runs, and with no version in the
> manifest every commit is one; to be looked at after the first install, which shows how the platform names the
> folder.

## Scope

In:

- One line, first under "On this machine:" in `honsha doctor`, inside a project and outside it. It is filled from the
  folder's name when Claude Code installed the plugin (7 to 40 hex digits; 12 today), or from git only when the
  plugin's folder holds its own `.git` (a clone, as in development), with whether it holds changes not committed;
  otherwise `unknown`.
- A sentence in the README's install section, and a lesson.

Out:

- The start context, at 2000 of its 2000 characters.
- `installed_plugins.json`: it names what new sessions get, not what this one runs.
- A file written at release; `honsha --version`; the commit in a closed work's Verification.

## Acceptance criteria

1. Run from a folder that Claude Code named by a commit, `honsha doctor` prints first under "On this machine:" an `ok`
   line naming that commit and that folder, with forward slashes.
2. Run from a plugin folder that holds its own `.git`, the line names `git rev-parse --short=12 HEAD` and the clone's
   folder, and says when git status shows changes not committed.
3. Any other folder gives an `unknown` line; a folder without its own `.git` inside another repository is never given
   that repository's commit.
4. The line appears inside and outside a project.
5. The start context is unchanged.
6. The doctor's tests run git only in folders of their own.
7. The README says where to see which commit runs.

## Plan

1. Test first in `scripts/commands/doctor.test.ts`: the helper takes the plugin's folder; four cases (a folder named
   `9b5cfeeffc1c`; a temporary repository, then a changed tracked file; a folder inside a repository; a plain folder);
   they fail today because the doctor prints no such line.
2. `doctor(folder, log, home, today, plugin = PLUGIN_ROOT)` and `pluginLine(plugin)` in `scripts/commands/doctor.ts`:
   `existsSync(join(plugin, ".git"))`, `git(plugin, "rev-parse", "--short=12", "HEAD")`,
   `git(plugin, "--no-optional-locks", "status", "--porcelain")`, and `basename(plugin)` against `/^[0-9a-f]{7,40}$/`;
   git only through `scripts/lib/git.ts`.
3. The README's install section; the lesson in `docs/lessons/installed-plugin.md`.
4. A trial with `node scripts/start.mjs cli doctor` from the working folder.

Assumptions: the platform names the folder by the commit while the manifest names no version, and its copy holds no
`.git`.

What could go wrong: the platform changes how it names folders, and the line says `unknown`, which is never false.

Set aside: a warning that a newer version is installed than the one that runs.

Approved: Yes, I approve everything: the seven works of the wave, with their lanes, plans and recommended choices.

## Outcome

### What changed

`honsha doctor` says first under "On this machine:", in a project and outside one, which commit of the plugin runs and
from which folder, with forward slashes. Where the plugin's folder holds its own `.git` (a clone, as in development),
git reads that `.git` alone: `rev-parse --short=12 HEAD`, and `status --porcelain` for ", with changes not
committed". Otherwise a folder named by 7 to 40 hex digits, as Claude Code names the copy that it installs, gives that
commit, and any other folder an `unknown` line. `doctor()` takes the plugin's folder, `PLUGIN_ROOT` by default, and
its tests run it from folders of their own. The README's install section says where to see the commit, and
`docs/lessons/installed-plugin.md` holds the lesson. The start context is unchanged.

Trial: `node scripts/start.mjs cli doctor` from the working folder, a git worktree, named its HEAD as its clone, in
the project and outside one, with ", with changes not committed" while there were some. `doctor()` given the
installed copy's folder named the commit of the folder's name, and given the folder that the platform's cache names
`unknown` it gave an `unknown` line.

### Deviations

- Git runs with `--git-dir=.git --work-tree=.`, which the plan's calls do not name: a `.git` that is no repository,
  such as an empty folder, made git read the repository above it and give that commit. Now it gives `unknown`, and
  the test covers it, as it covers a clone with no commit yet.
- What git cannot tell is said as unknown, never taken for an answer: a git that cannot be started gives an `unknown`
  line that says so, and the doctor still reaches its own line about git; a status that fails names the commit and
  says that whether the clone holds changes is unknown. Tests cover both.
- The status runs with `-c core.fsmonitor=false`: a clone's own configuration could otherwise name a program that
  every status runs. A test shows that such a program does not run.

### Left over

- A clean filter that a clone's configuration names still runs where the status reads a file whose stat data has
  changed: the doctor is as safe as the clone's `.git` is. The comment of the status call says so.

### Review

- Round 1, on 047751f: reviewer pass (1 low); security-reviewer pass
- Round 2, on 71e5890: reviewer fail (1 medium); security-reviewer pass
- Round 3, on 1421e25: reviewer pass; security-reviewer pass

What the last round left open, in the reviewers' words:

**security-reviewer**: what it left open is not written here, since anyone can read this repository (`public` in `honsha.json`). Its report is on the machine that made the review, in the plugin's folder inside git's own.

### Verification

- `pnpm check`: passed
- `mkdir -p coverage && node --test --experimental-test-coverage --test-reporter=dot --test-reporter-destination=stdout --test-reporter=lcov --test-reporter-destination=coverage/lcov.info`: passed
- gitleaks: no secret in the work's commits
- coverage: the tests run 100% of the 52 lines that the change adds and the coverage report counts, and the profile asks for 90%

Verified on commit 1421e25, 2026-12-12, by `honsha work close`.
