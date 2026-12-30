# Reference

Every command, every setting and the agents. The [README](../README.md) says what the plugin is for and how to begin.

## Commands

`honsha` works in the shell of a session of Claude Code. The session runs most of these by itself, and you can ask it for any
of them; it runs `init`, `lesson share` and `lesson unshare` only when you say so, and `host apply` is yours alone to run.
Each one prints what comes next, and `honsha help` prints them all. `honsha doctor` says first which commit of the plugin runs.

| Command                                                             | Module         | What it does                                                                                                                                                                                                                                                            |
| ------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `honsha work new <slug> --lane <lane>`                              | `flow`         | Opens a work: its file and its branch. Also `--title`, `--reference`.                                                                                                                                                                                                   |
| `honsha work plan`                                                  | `flow`         | Says what the plan lacks before you read it, and which open works it would meet.                                                                                                                                                                                        |
| `honsha work lane <lane>`                                           | `flow`         | Has the work take a larger lane.                                                                                                                                                                                                                                        |
| `honsha work update`                                                | `flow`         | Merges the default branch into the work.                                                                                                                                                                                                                                |
| `honsha work check`                                                 | `flow`         | Says what the work lacks, and where its gates pass, how it is closed.                                                                                                                                                                                                   |
| `honsha work close`                                                 | `flow`         | Records review and verification, commits, pushes. On your yes only in the cases that `honsha work check` names.                                                                                                                                                         |
| `honsha work wait`                                                  | `flow`         | In the background: ends once you merged or closed the pull request, or a check of it failed, and says what comes next. After a day it ends by itself.                                                                                                                   |
| `honsha work reopen`                                                | `flow`         | Opens a closed work again, for what you ask before you merge or to correct a check that failed there.                                                                                                                                                                   |
| `honsha work clear`                                                 | `flow`         | Clears what merged works left: worktrees, branches, origin's refs. Then runs the commands of `publish`, once for a merge.                                                                                                                                               |
| `honsha review`                                                     | `review`       | Looks for secrets and known vulnerabilities, builds the pack, names the reviewers to start.                                                                                                                                                                             |
| `honsha review checks`                                              | `review`       | Runs the project's checks on the commit that the reviewers are reading: where they fail, the round fails.                                                                                                                                                               |
| `honsha review record`                                              | `review`       | Records the reviewers' answers, stops the checks of a round that these failed, and says what comes next: at each third round in a row that fails, to ask you.                                                                                                           |
| `honsha review ask`                                                 | `review`       | Without `flow`: keeps what you asked, for the reviewers.                                                                                                                                                                                                                |
| `honsha publish`                                                    | `review`       | Without `flow` and `guards`: pushes the change to the default branch as one commit, once checks and review passed on it, and the host's `publishChecks`.                                                                                                                |
| `honsha verify`                                                     | `quality`      | Runs the project's checks.                                                                                                                                                                                                                                              |
| `honsha dependencies`                                               | `dependencies` | Names the packages that a change moves, and the branches that move some too.                                                                                                                                                                                            |
| `honsha outdated [--json]`                                          | `dependencies` | Runs the project's own list of what can be updated, or says that no file there names a package.                                                                                                                                                                         |
| `honsha lesson add <store> <topic>`                                 | `lessons`      | Writes a lesson from stdin, in `project`, `machine` or `shared`.                                                                                                                                                                                                        |
| `honsha lesson find [word…]`                                        | `lessons`      | Prints the ten lessons that hold the most of the words; alone, the topics.                                                                                                                                                                                              |
| `honsha lesson share [folder]`                                      | `lessons`      | Has every project on this machine read a folder of lessons of yours; alone, names them.                                                                                                                                                                                 |
| `honsha lesson unshare <folder>`                                    | `lessons`      | Has no project read it any longer.                                                                                                                                                                                                                                      |
| `honsha assess [security] [quality]`                                | `upkeep`       | Begins an assessment and builds the assessors' packs.                                                                                                                                                                                                                   |
| `honsha assess record`                                              | `upkeep`       | Writes the reports from the assessors' answers.                                                                                                                                                                                                                         |
| `honsha upkeep [all] [--json]`                                      | `upkeep`       | Gathers what a review of the upkeep reads. Changes nothing.                                                                                                                                                                                                             |
| `honsha upkeep record <commit>`                                     | `upkeep`       | Keeps that the review is done, and closes the assessments that it read.                                                                                                                                                                                                 |
| `honsha init [folder]`                                              | `setup`        | Makes a repository join. Also `--without`, `--hooks`, `--branch`.                                                                                                                                                                                                       |
| `honsha modules`                                                    | `setup`        | Names the modules, and which are off here.                                                                                                                                                                                                                              |
| `honsha host`                                                       | `setup`        | Says where the repository's settings on its host differ from what the plugin wants. Changes nothing.                                                                                                                                                                    |
| `honsha host apply`                                                 | `setup`        | Puts them right, and notes for the sessions what the host shows to you alone. You run it, by the line that `honsha host` prints: in a session it refuses to start.                                                                                                      |
| `honsha doctor [--read-only] [--project] [--without-host] [--json]` | `setup`        | Says what the machine and the project lack and whether a newer version is published, and places missing git hooks. With `--read-only`, it changes nothing in the project; with `--project`, it leaves the machine out; with `--without-host`, it asks the host nothing. |
| `honsha levels [--json]`                                            | `setup`        | Says which model and effort each activity is at.                                                                                                                                                                                                                        |
| `honsha times`                                                      | `setup`        | Prints how long the last checks, reviews and publications took here, for another program to read.                                                                                                                                                                       |
| `honsha topics [card]`                                              | `setup`        | Prints when to consider what, or one card: `code` or `security`.                                                                                                                                                                                                        |

## The settings

The profile of a project is `honsha.json`, at the repository's root. Every key is optional; one that the plugin does not know is refused.

| Key                       | Default  | What                                                                                                                     |
| ------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------ |
| `format`                  | `1`      | The form of the plugin's files in the project: `honsha init` writes it.                                                  |
| `language`                | `"en"`   | The language of the project's documents.                                                                                 |
| `defaultBranch`           | `"main"` | The branch that you merge into.                                                                                          |
| `provider`                | `"none"` | The name of a host's module, as `"github"`, or `"other"`, or `"none"`.                                                   |
| `public`                  | `null`   | Whether anyone can read the repository: security findings are then not committed.                                        |
| `modulesOff`              | `[]`     | The modules that the project goes without.                                                                               |
| `pointsOff`               | `{}`     | The points of [the standard](standard.md) that you gave up, each with the reason: `honsha doctor` proposes them no more. |
| `activities`              | –        | The model and the effort of `plan`, `code` and `review`, that of `review` by its short name: see `honsha levels`.        |
| `verify`                  | `[]`     | The commands that check the project, in order.                                                                           |
| `coverageReport`          | `""`     | The LCOV report that a command of `verify` writes.                                                                       |
| `coverageMinimum`         | `90`     | How many in a hundred of a change's added lines the tests must run.                                                      |
| `sensitivePaths`          | `[]`     | Files and folders whose changes are always read for security, whatever the capitals of their names.                      |
| `acceptedVulnerabilities` | `[]`     | The vulnerable dependencies that you took, each with the reason.                                                         |
| `outdated`                | `[]`     | The commands that list which dependencies can be updated, and change nothing.                                            |
| `publish`                 | `[]`     | Commands that bring a merged or published change to where it is used.                                                    |
| `publishChecks`           | `[]`     | Checks of the host, by their names, that `honsha publish` waits for before the default branch moves.                     |
| `securityAssessmentDays`  | `30`     | How long an assessment of the security is current; `0` asks for none. One stays current while nothing changes.           |
| `qualityAssessmentDays`   | `90`     | The same, of the quality.                                                                                                |
| `upkeepReviewDays`        | `30`     | How long a review of the upkeep is current.                                                                              |

[project/data-model.md](project/data-model.md) gives the form of each, and [standard.md](standard.md) says what a project is
best like.

## What a project has to have

What the plugin asks of a project, whatever its profile says:

- **Node.js 26 or later** is the `node` of the PATH in the repository's folder, on every machine that uses the plugin there.
- **The places are fixed**: `honsha.json` at the top of the repository, since one in a folder inside it is refused,
  `docs/project/`, and the other folders of `docs/` that the modules write in.
- **The commands of the profile** run in `sh`, on Windows too.
- **A check at least**: with `quality` on and `verify` empty, no change can be reviewed or finished.
- **Coverage**, where it is wanted, is a report in LCOV.
- **The host** is asked where the plugin has a module for it, today GitHub; on another, what it protects is yours to see to.

With `flow` on, every change is a work on a branch `work/<number>-<slug>` that you merge. With `guards` on, commits follow
Conventional Commits.

A module that a project names in `modulesOff` goes off once the default branch holds the key: until then a change is
held to it. The change by which a project joins goes without what it leaves out from the start, but for `review` and
`security`, which go off once it is merged. `setup` is always on, and the module of a host follows `provider`.

The model and the effort of `review`, in `activities`, count once they are merged too: until then the reviewers start as
the merged profile says, and in a project that joins as the plugin does by itself. And anyone can read the repository,
for what is committed of its security, where the merged profile or the change's own says so (`public`), and it is not
known where either leaves the key out, or none was merged: a `false` counts once it is merged. Its host is asked where
either names one. Where neither does, what is not known counts as if anyone could read it, also in a repository with no
remote. Of `verify` and the coverage the change's own count, and where they are not the merged ones, the reviewers and
you are told.

Another `defaultBranch` counts once it is merged too: until it is merged a change is read against the one before. The
one before is looked for on origin's own default branch, or with no origin on `main` or `master`: `honsha doctor` says
where none is found. Where you added the remote by hand, the clone may not know which one origin's is: the commands then
stop, and say what to run. They stop too while origin's own holds no `honsha.json` and yours names another branch, as in
a clone of a project that joined on `develop`: if that is where you merge, run `git config honsha.defaultBranch
develop`, once in each clone. `honsha init --branch` does it in the one where the project joins. It is your word: while
the commands stop, a session is refused that line even where `modulesOff` names `guards`. Once you said a branch so, its
`honsha.json` is the merged one: it says the default branch whatever a change says in its own, and a module is off only
where both turn it off. Until that branch holds one, the change's own says both, as in a project that joins, and has to
name that branch. As soon as origin's own default branch holds one, that one is the merged one, and what you said counts
no more.

**Commands after a merge** (`publish`): with `flow` on, `honsha work clear` runs them once you merged a work, in the
folder that has the default branch, which is to hold nothing that is not committed. They are those that the default
branch holds, and run once for a merge, only in the clone where the work was closed. Where one fails the session tells
you, and the next `honsha work clear` runs them again from the first: a command that may not run twice sees to that by
itself. Without `flow` and `guards`, `honsha publish` runs them at its end.

**What others wrote**: `honsha publish` makes one commit of a change, under the name that git gives in that clone. So it
stops where a commit of the change has an author with another address, and names them. Such a change goes out by a
branch, reviewed there before it is pushed, that you merge.

**Checks of the host before a publication** (`publishChecks`): `honsha publish` sends the commit to a branch
`publish/…`, waits there for the checks that you named, and moves the default branch only once all passed. So the
project's pipeline has to run on a push to `publish/**` too. The command waits an hour at most, and stops once none of
the named checks ran for five minutes and one of them did not begin: where a check waits for another, name both. A job
that the pipeline skips has not begun, and neither has one of GitHub Actions that something else than a push started.
Where one fails, the default branch stays where it was, and the next publication takes that branch away. Where the
changes are merged by pull requests the key does nothing: there, have the host ask for the checks.

A change that takes a check out of the list waits for it still, and the rule that `honsha host apply` put on the host asks
for it until you change that rule, which no command does. So take a check away in this order: publish the shorter list, take
the check out of the ruleset `honsha` in the repository's settings, and only then out of the pipeline. Where the host cannot
run it any more, take it out of the ruleset first, and then run the push that `honsha publish` names as it stops: it is of
the commit that the other checks passed on. The next `honsha publish` ends that publication.

## What it wants of the host

`honsha host` and `honsha doctor` say how each of these stands, and `honsha host apply` puts right what differs, but for
what you gave up under `pointsOff`:

- a pull request is merged by a squash alone, and the commit takes its title;
- a branch is deleted once its pull request is merged;
- the default branch is neither deleted nor rewritten, by anyone;
- with `flow` on, nothing goes into the default branch but by a pull request. It asks for no approval;
- without `flow` and `guards`, and with `publishChecks` in the merged profile, the default branch moves only to a commit that
  passed those checks;
- the host warns of vulnerable dependencies.

Both are about the repository of `origin`, and where its address does not say which that is they ask nothing and say why.

- The rules of the default branch go in a ruleset of GitHub named `honsha`, which you can change or take away in the
  repository's settings. The command changes no other ruleset, keeps what you added to its own, and takes a stricter rule for
  no difference. Where GitHub's plan does not offer one, the line gives what GitHub answers, and the rest is put right.
- Where someone may pass a rule by a push, the line opens with `wrong`: you take them out in the repository's settings, and
  the command never does.
- Whom a rule lets pass, and whether the warnings are on, GitHub shows to an administrator alone. Where the sessions work as
  another account, what your `honsha host apply` sees is kept in git's own folder of this clone, and they say it with its
  day, until you run it again. What your account is not shown either stays not known: you look for it in the settings.
- A server of GitHub Enterprise with a name of its own is asked only where your `GH_HOST` is that name. One under `ghe.com`
  needs nothing.

## The agents

An agent starts with a fresh context and one file to read, the pack. It reads the repository, changes nothing and runs no
command. The session starts it.

| Agent                      | When it acts                                                                 | What it may do                                                                                      |
| -------------------------- | ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `honsha:reviewer`          | In each round of a review.                                                   | Judge the change against what you asked and the conventions: its verdict passes or fails the round. |
| `honsha:security-reviewer` | In the same round, where the change is large or touches something sensitive. | Look for holes that the change brings in: one of medium severity or more fails the round.           |
| `honsha:security-assessor` | In an assessment of the security.                                            | Look for holes in the whole project: its answer becomes the report.                                 |
| `honsha:quality-assessor`  | In an assessment of the quality.                                             | Hold the code of the whole project against the plugin's practice: its answer becomes the report.    |

## The shells of Windows

A session runs git and the host's program with Bash: `guards` sends there a line of PowerShell that names git, and the module
of the host one that names the host's program, since only the lines of Bash are read. In your own terminal you use the shell
that you like.

On Windows each shell has a launcher of its own: Git Bash takes `honsha`, PowerShell `honsha.ps1` and cmd
`honsha.cmd`. PowerShell hands the command its arguments as they were written. cmd reads the line that calls
`honsha.cmd` before the launcher runs, and the launcher's own line once more: in cmd, and wherever the launcher is
called by that name, an argument that holds `&`, `|`, `<`, `>`, `^`, `%` or a double quote is written as cmd wants
it. In a terminal of Windows PowerShell where scripts are disabled, `honsha` says so and does not start: `honsha.cmd`
serves there, or a policy that lets a local script run. A session is not held by that policy, since Claude Code starts
its PowerShell past it.
