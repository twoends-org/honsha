# Data model

## Key facts

- **Storage**: files alone, no database: in the repository of a project that has joined, in git's own folder of its clone,
  and in `.honsha/` in the person's home. The plugin owns the shape of each.
- **Definitions**: the types and parsers of the file that owns each: the profile in `base/profile.ts`, with the keys of
  each module in its `settings.ts`; the rest in the module that writes it, named below.

## Entities

### In the repository

**Profile**: `honsha.json` at the root; every key optional, an unknown one refused. [The reference](../reference.md) says what
each key is for and its default.

| Key                       | Module         | Form                                                                                                                                               |
| ------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `format`                  | the base       | a whole number, from 1 to the form that the plugin writes; 1 where it is not said                                                                  |
| `language`                | the base       | a language tag, of 10 signs at most                                                                                                                |
| `defaultBranch`           | the base       | letters, digits, `.`, `_`, `/` and `-`, 30 signs at most, a letter or a digit first                                                                |
| `provider`                | the base       | the name of a host's module, `"other"` or `"none"`                                                                                                 |
| `public`                  | the base       | `true`, `false`, or `null` where nobody said                                                                                                       |
| `activities`              | the base       | `plan`, `code` and `review`, each with a `model`, an `effort`, both or neither, by name; the model of `review` by its short name, of letters alone |
| `modulesOff`              | the base       | names of modules, but `setup` and those of a host                                                                                                  |
| `pointsOff`               | `setup`        | an object: under the name of a point of the standard, of 40 letters at most, the reason, on one line                                               |
| `publish`                 | the base       | commands, each on one line                                                                                                                         |
| `publishChecks`           | `review`       | names of checks of the host, each once, of 100 signs at most and on one line                                                                       |
| `verify`                  | `quality`      | commands, each on one line                                                                                                                         |
| `coverageReport`          | `quality`      | a path inside the repository, on one line                                                                                                          |
| `coverageMinimum`         | `quality`      | more than 0, and 100 at most                                                                                                                       |
| `qualityAssessmentDays`   | `quality`      | whole days, or 0 where no assessment is asked                                                                                                      |
| `sensitivePaths`          | `security`     | paths from the root, with `/`: no pattern, no `./` or `/` first, no `..`; compared without telling capitals apart                                  |
| `securityAssessmentDays`  | `security`     | as `qualityAssessmentDays`                                                                                                                         |
| `acceptedVulnerabilities` | `security`     | objects of `id`, `package` and `accepted` and no other key, each text on one line                                                                  |
| `outdated`                | `dependencies` | commands, each on one line                                                                                                                         |
| `upkeepReviewDays`        | `upkeep`       | whole days, one at least                                                                                                                           |

**The form of these files** is one number for the whole project, `format`, and is 1 in this version (`FORMAT` in `base/profile.ts`).
The version that writes another form brings the command that takes a project there.

`honsha init` writes a new profile with every key and its default, and reads `defaultBranch` from the repository and
`provider` from the address of `origin`. The commands run in `sh` on every system, on Windows the one of Git for Windows,
which rewrites an argument that begins with `/` as a path. A change of the profile is always read for security. What
the change that brings the first one is held to is in `architecture.md`, under "The modules", 7 and 8.

**Work** (`modules/flow/work-file.ts`): `docs/work/<number>-<slug>.md`, committed with its change, on the branch
`work/<number>-<slug>`.

| Field       | Type                           | Note                                                                        |
| ----------- | ------------------------------ | --------------------------------------------------------------------------- |
| Lane        | `quick`, `standard`, `planned` | only made larger, by a command                                              |
| Status      | `open`, `closed`               | written by the close and by the reopening                                   |
| Branch      | text                           |                                                                             |
| Reference   | text, optional                 | what the work answers, as the person named it: an issue, an entry of a list |
| Opened      | moment                         | the day and the minute on the machine's clock, as `2026-12-15T10:32+01:00`  |
| Closed      | moment                         | taken away by a reopening                                                   |
| Reopened    | moment                         | taken away by the next close                                                |
| Development | `<hours>h <minutes>m`          | from the opening to the commit that the person answered on, over reopenings |
| sections    | Markdown                       | Intent, Scope, Acceptance criteria, Plan, Outcome                           |

- The plan holds a line `Writes:`, the paths that the work writes, and a line `Approved:`, what the person decided.
- The quick lane's file holds no Scope, criteria or Plan.
- A line of the form `<…>` is a place that waits to be filled: the work does not close while one is there.
- Under Outcome the close writes `Review`, a line for each round, and `Verification`, what the gates proved and each
  criterion that the last round did not verify.

**Lesson** (`modules/lessons/lessons.ts`): a `## ` heading and three fields, `Symptom`, `Cause`, `Do`, of 300 characters at
most. A topic is a file of ten at most, `docs/lessons/<topic>.md`; a shared folder holds
`<topic>.md`.

**Check put off** (`modules/upkeep/checks.ts`): an item of `docs/checks.md`,
`- <YYYY-MM-DD>, <who answers for it>: <what to look at>`. The change that settles it takes it out, with the file where it
was the last. **Note**: an item of `docs/notes.md`, what a session noticed outside its change, or a review of the upkeep
left for the next, until one takes it out.

**Assessment report** (`modules/upkeep/assessment.ts`): `docs/security/assessment.md` and `docs/quality/assessment.md`. Its
first lines say when it was made, of which commit, by which change, and the count of findings by severity. It is open until
a review of the upkeep is recorded on a commit that holds it (`heldAt` in `modules/upkeep/reports.ts`). Where anyone can
read the repository, or that is not known, the one on security holds the count alone, and nothing of the scans. The one on
quality never says what its assessor happened to see of the security: under that heading it names the report on the machine
that holds it, in the same words where nothing was seen.

### In git's own refs

`refs/honsha/sent` is the commit that the last push of `honsha publish` sent, and `refs/honsha/judged` the one that it was
made from. By them the next run knows a change that is out, though the push's answer was lost, and git keeps the commits
that were joined. Every worktree of the clone shares them, and the next publication writes over them.

`refs/honsha/passing` is the commit that waits for the checks of `publishChecks`, on the branch `publish/<its first 12
signs>` of origin's. Both go once the default branch moved to it, or as another commit is sent in its place.

### In git's own folder

In the clone's own configuration, `honsha.defaultBranch`: the branch that the person said they merge into, where origin's
default one holds no profile. They write it, or `honsha init --branch` does as the project joins.

In a folder `honsha/` inside git's own: the worktree's, but for what is marked as shared, which every worktree of the clone
reads.

| Path                                           | What it holds                                                                                                           |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `request/<change>.md`                          | what the person asked, where no work holds it                                                                           |
| `review/<change>/round-<n>/`                   | a round: its record `meta.json`, the pack, the patches, each answer and report, and how its checks ended, `checks.json` |
| `review/<change>/round-<n>/checks-stop`        | nothing: where it is there the reviewers failed the round, and its checks end                                           |
| `review/<change>/<reviewer>-report.md`, shared | the last round's report of each reviewer, kept at the end of the change                                                 |
| `assessment/<change>/`                         | the record `meta.json` of an assessment, each kind's pack and answer                                                    |
| `assessment/<change>/<kind>-report.md`, shared | the whole report of an assessment                                                                                       |
| `own-<slug>`                                   | the name of a change that a command makes, until it is committed                                                        |
| `review/<change>/checks-running`               | the number of the process that runs the checks of a change                                                              |
| `scans/`, `packages/`                          | what the scanners and the commands of `outdated` printed                                                                |
| `apart-<process>/`                             | what git shows gitleaks of the commits while that process scans them; the next scan clears what a killed one left       |
| `verify.log`, `publish.log`                    | the output of the last run of `verify`, and of the commands of `publish`                                                |
| `passed-verify.json`                           | the last run of `verify` that passed, on which files, with the coverage report that it wrote                            |
| `times.jsonl`, shared                          | how long the last 500 checks, rounds and publications took, one a line: the form is in `docs/programs.md`               |
| `pull-request/<work>.md`                       | the text of the work's pull request                                                                                     |
| `checked-commit.json`                          | the commit that passed the last check, what its gates proved, when it was ready                                         |
| `closed-work.mark`                             | the close that a command made, from which one that was cut short goes on                                                |
| `awaits-merge/<work>`, shared                  | when a work was closed in this clone, until its merge had the commands of `publish` run                                 |
| `wait/<work>.running`                          | the number of the process of `honsha work wait` that follows the pull request of the work                               |
| `wait/<work>.failed`                           | the commit of the work whose failed checks `honsha work wait` told last                                                 |
| `publish-running`, shared                      | the number of the process of `honsha work clear` that runs the commands of `publish`                                    |
| `sent-back`                                    | the agents whose answer the hook sent back, each once                                                                   |
| `host-seen.json`, shared                       | what the person's last runs of `honsha host apply` saw of the host's settings                                           |
| `upkeep-review.json`, shared                   | the last review of the upkeep: `{ "date": "2026-12-22", "commit": "<the hash>" }`                                       |

Beside that folder, `honsha-scan.<process>/` is the same for the hook `pre-commit`, while a commit is made.

**Seen settings** (`modules/setup/host-seen.ts`): `{ "of": "<mark>", "seen": { "<setting>": { "day", "passing" } } }`, the settings
that were as the plugin wants them, each with its day and, of a rule, whom it let pass, where the host showed that. The mark is of the address of `origin`,
of the default branch and of the checks that the host is asked to hold it to: for others the record says nothing.

**Review round** (`modules/review/report.ts`): its record holds the number, the commit read (`head`), the base that the
change was read from (`base`), the reviewers called, and the mark of what was asked (`asked`). Where the host was asked who
reads the repository, it holds the answer too (`readers`).

- The base is the commit where the change leaves the default branch, by the module that keeps the project's changes
  (`start` in `Keeper`, `base/module.ts`): with `flow`, the local branch, or origin's, as the last fetch left it, where
  that is ahead; without it, origin's wherever it is here, since what only this clone holds nobody read yet.
- A round stands for a commit where it read the same change from the same base, with every reviewer that the change calls
  for now.
- How the checks of a round ended (`checks.json`) is `{ "problem": "<what stops the change>" or null, "said": [<lines>] }`. A
  round is complete once every reviewer answered and its checks ended, and passes where both passed; the checks may run
  again on it. Where a reviewer failed it, it is complete without its checks, which may have been stopped: then no
  `checks.json` is there, and none is run for it any more.
- An answer is kept as its agent ends, the first for a round, and is never erased. A round with no answer gives its number
  to the next.
- What a reviewer that is not the security's saw of it stands under a heading of its own and goes in no commit, whoever can
  read the repository: a work's file says that there is some, and where the report is kept.
- A criterion that a report answers with neither `met` nor `not met` is not verified: it fails nothing, and the person is
  told.
- A record that cannot be read stops every command that needs it, with its path and the way out.

**Checks that passed** (`modules/quality/passed.ts`): git's tree of the commit, the commands, the system that they ran on, how
long they took, and the coverage report with its place. The next step of the same clone takes it in place of a run, where all of
these are the same and nothing is uncommitted. It goes as another run begins or one fails, and one that cannot be read
counts as none.

### In the person's home

`.honsha/lessons/<topic>.md` holds the machine's lessons, in the form of a project's. `.honsha/shared-lessons.json`,
`{ "folders": ["<whole path>"] }`, names the folders of lessons that every project on this machine reads, each by where its
path leads: `honsha lesson share` writes it. The sessions of every project write these two, so a command writes the new text in a lock
beside it, `<file>.lock`, that only one at a time can make and that then takes the file's place: another waits, and past
two seconds writes nothing and says so. `.honsha/published.json`,
`{ "day": "<day>", "asked": "<commit>", "published": "<commit>" or null }`, keeps for the day what the plugin's repository
answered to the copy at `asked` (`base/newer.ts`): where it is not there or cannot be read, it is asked again.

## Relationships

- A change has one or more rounds of review. A work is a change with a file; it may name what it answers.
- A project reads its own lessons, the machine's and the shared ones; it writes its own and the machine's, and a shared
  one only where its repository holds the folder.
- An assessment is one change, with a report for each kind that it assesses.

## Invariants

- A change ends only where its last round passed on that very change, read from the same base, and its gates pass on that
  commit: `honsha work close` and `honsha publish`.
- `honsha publish` moves the default branch only to a commit on which each check of `publishChecks` passed on the host.
- With `flow` on, a file is edited only on a work's branch, and once the plan is approved where the lane has one:
  `modules/flow/edits.ts`.
- A work of the quick lane changes no file that is read for security.
- No answer of an agent passes through the session's hands: `base/hook-agent-stop.ts` keeps it.
- What the plugin reads of a repository by itself it reads through no symbolic link: `base/paths.ts`, `base/files.ts`.
