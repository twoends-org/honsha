# The standard of a project

What a project that has joined is best like, whatever it is made of. Nothing here is asked for: `honsha doctor` names the
points that a project lacks, each with the way to it, and stops no change. One that does not serve the project the person
gives up, with the reason, in `honsha.json`, and the doctor then says `off` with that reason and proposes it no more:

```json
"pointsOff": { "history": "The host's plan offers no protection of a branch." }
```

A setting of the host is given up once the default branch says so.

## Points that the doctor looks at

| Name             | What the project has                                                                                                                                                                                    | Why                                                                      |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `readme`         | A `README.md`: what the project is for, how it is started and how it is changed                                                                                                                         | Whoever arrives begins there                                             |
| `instructions`   | A `CLAUDE.md` of 200 lines at most; what holds for some files alone is in `.claude/rules/`, under their paths                                                                                           | Every session reads it whole                                             |
| `documents`      | The four documents of `docs/project/`, written: `vision.md`, `architecture.md`, `conventions.md`, `data-model.md`                                                                                       | A session finds what it has to know in the same place in every project   |
| `folders`        | Any other document straight in `docs/`, in no folder of its own. Of a research stays the decision with its reason                                                                                       | A document in a folder of its own is not found, and grows old there      |
| `knowledge`      | What the sessions learnt, in `docs/project/` or in a lesson, and nothing in the notes that Claude Code keeps on one machine                                                                             | Another machine, and another person, do not have those notes             |
| `coverageReport` | A coverage report in LCOV, written by a command of `verify`                                                                                                                                             | The tests are held to the lines that a change adds                       |
| `pipeline`       | A pipeline on the host that runs the project's checks: the doctor looks whether its text names them, and not what it runs                                                                               | A change made without the plugin passes them too                         |
| `sensitivePaths` | The paths whose changes are always read for security: sign-in, permissions, money, personal data                                                                                                        | The names of the files alone do not tell them                            |
| `outdated`       | The command of the package manager that lists what can be updated                                                                                                                                       | The review of the upkeep proposes the updates                            |
| `exactVersions`  | Each dependency at one version, and at no range, also where the package is of the repository itself                                                                                                     | No version comes in that nobody chose                                    |
| `releaseAge`     | A wait before the package manager takes a new version. Seven days is a good one: the doctor looks whether a file of the repository sets one, and judges neither its length nor which folders it reaches | One that was tampered with is most often found and withdrawn within days |
| `squash`         | On the host, a pull request merged by a squash alone, under its title                                                                                                                                   | The default branch has one commit for each change                        |
| `deletion`       | On the host, a branch deleted once its pull request is merged                                                                                                                                           | What is left is what is still open                                       |
| `history`        | On the host, a default branch that nobody deletes or rewrites                                                                                                                                           | The guards stop mistakes, and only the host is a boundary                |
| `pullRequest`    | On the host, with `flow` on, nothing into the default branch but by a pull request                                                                                                                      | The same                                                                 |
| `checks`         | On the host, without `flow` and `guards` and with `publishChecks` in the profile, a default branch that moves only to a commit that passed those checks                                                 | What is published straight to that branch was checked before it is there |
| `warnings`       | On the host, the warnings of vulnerable dependencies                                                                                                                                                    | A vulnerability is found in what the project holds already               |

`honsha host` says the last six one by one, and gives the person the line that puts right those that they did not give up.

## Points that a person decides

- **The modules** are all on. `flow` and `guards` are off together, and only in a tool that is published straight from its
  default branch. `honsha doctor` names each that is off.
- **The checks** (`verify`) hold the types, the lint, what is never used, the format and the tests, as far as the project's
  language has them.
- **The reviews** come every 30 days for the security and the upkeep, and every 90 for the quality: `securityAssessmentDays`,
  `upkeepReviewDays` and `qualityAssessmentDays` change that, and 0 asks for no assessment.
- **Who can read the repository** is said in the profile (`public`). `honsha init` and `honsha doctor` ask for it where the
  plugin knows no host that could say it, also where there is no remote.
