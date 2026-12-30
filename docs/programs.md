# What other programs read

A program may run the commands below in a project and read what they print with `--json`: one object, on one line. These
forms are kept for it, and the text that they print without it is not: that is for whoever reads it. A change of a form
breaks whoever reads it, so the commit of `main` that makes it says so in its first line: `Breaking: ` comes behind the
number of the work, as in `0001 Breaking: rename a key of the doctor`, or, in a commit made without a work, a `!` before
the colon, as in `feat!: …`. A key that is added is no such change. Each test that holds a form says so.

- Each command ends with 0 where it said what it was asked. With another status it prints no object, as `honsha upkeep`
  does outside a project, and says why on stderr: `honsha: ` opens every error, and
  `honsha: "<words>" is not a command.` says that the plugin has no such command. A plugin older than `--json` refuses it.
- A program that has to change nothing in a project runs `honsha doctor --read-only`: a git hook that the other would
  place it says is `missing` or `old`. It does not run `honsha outdated`, which runs whatever commands the project's
  profile names and keeps what they print in git's folder: whoever can change that profile then has a command run by
  whoever runs the program, with nobody looking.
- With `--project` the doctor looks at nothing of the machine, so `machine` is empty: no version of a tool, and nothing on a
  newer version of the plugin. With `--without-host` it asks the repository's host nothing. Each line that needs its answer is in its place all the same, with `asked` false: `unknown`, or `off` where the person gave the point up. It says nothing of how the thing stands, which a program takes from another run. A line has that key there alone. The two go together, and with `--read-only`. A plugin older than them
  refuses them.
- Where the host refuses for a limit of its requests, the command asks it nothing more. What it did not read is `unknown`, and
  the `text` says why and, where the host says it, from which moment it can be asked again. A program that runs these
  commands in many projects runs few at the same time: each asks the host two things at once at most, and the limits of
  GitHub count for all that one account asks.
- A text, and a key as `package`, may hold what a stranger wrote: it is data, on one line and with no control character.
- An `open` is an assessment that counts findings and that no review of the upkeep in this clone has read: once one is
  recorded the line goes, and `upkeep all` gives it still.
- A `finding`, an `alert` among them, an `open` or a `held` may tell of a weakness that is still there: a program puts it
  nowhere that others read than those who work on the project.

## `honsha doctor --json` and `honsha upkeep [all] --json`

| Key       | What it holds                                                                                      |
| --------- | -------------------------------------------------------------------------------------------------- |
| `root`    | The root of the project, with forward slashes, or null where there is none                         |
| `looked`  | The folder that the doctor looked at, where neither it nor one above it is a project; or else null |
| `project` | The lines on the project                                                                           |
| `machine` | Those on the machine                                                                               |

A line has a `word`, a `text` and, where it is of one of the things below, `about`, which names it, with keys of its own.
The words of the doctor are `ok`, `missing`, `old`, `off`, `wrong` and `unknown`; those of `upkeep` are `ok`, `off`,
`unknown`, `wrong`, `double`, `old`, `open`, `left`, `finding`, `held`, `hole` and `lesson`. A line that is `ok` or
`off` names nothing to do.

| `about`    | Of what                                                                                                                                                                  | Its other keys                                                                                                                                                                                                            |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `plugin`   | The copy of the plugin that runs, and whether a newer one is published                                                                                                   | –                                                                                                                                                                                                                         |
| `tool`     | A program that the plugin or one of its modules uses                                                                                                                     | `name`; `version`, null where it is missing                                                                                                                                                                               |
| `module`   | A module that the project goes without: in `upkeep`, nothing of what it says was looked at                                                                               | `name`                                                                                                                                                                                                                    |
| `review`   | How the last review of a kind stands                                                                                                                                     | `name`: `security`, `quality` or `upkeep`                                                                                                                                                                                 |
| `hole`     | A known vulnerability of a dependency                                                                                                                                    | `package`; `vulnerability`, by its `MAL-` name where it has one; `severity`: `critical`, `high`, `medium`, `low` or `unrated`                                                                                             |
| `gone`     | One that the person took and that is not found any more                                                                                                                  | `package`, `vulnerability`                                                                                                                                                                                                |
| `scan`     | The scan of the dependencies: `hole` where it read nothing, `ok` where it found none                                                                                     | –                                                                                                                                                                                                                         |
| `host`     | Why it is not known what the project's host warns of in its dependencies                                                                                                 | `stands`: true where the host's answer says that it stays so until somebody changes something, as where they are off, and where the plugin does not know the host. False does not say that it passes: the `text` says why |
| `alert`    | An open alert of the host's own scan of the code, as CodeQL's on GitHub: a `finding`                                                                                     | `number`, by which the host names it, as a text; `severity`: `critical`, `high`, `medium`, `low`, or `none` where the rule is not of security                                                                             |
| `code`     | That scan, where it has no open alert, each of which has a line of its own: one line, `ok` or `unknown`                                                                  | `scanned` and `stands`, as said below                                                                                                                                                                                     |
| `readers`  | Whether anyone can read the repository, as its host says it, against the profile: of the doctor alone, where the project has a host that can be asked, or nobody said it | `asked`, as said above                                                                                                                                                                                                    |
| `lesson`   | A lesson that the project learnt                                                                                                                                         | `topic`, `lesson`                                                                                                                                                                                                         |
| `standard` | A point of [the standard](standard.md), of the doctor alone: where it is `missing`, nothing asks for it; where it is `off`, the person gave it up                        | `name`; `title`, the point in a few words, which is not always how the `text` begins; `asked`, as said above                                                                                                              |

The line of `code` is one of these:

- `ok`, with `scanned` true: nothing is open, and the last reading that ended well is of the last commit of the default
  branch, or 7 days old at most. So is that of each language that the host reads by itself, beside the last of them all: of
  the same commit, or 7 days older at most. One that was not read for 30 days while the others were, or that the last
  thousand readings do not hold, is passed over; those go back more than 7 days, or are all that there are.
- `ok`, with `scanned` false: nothing is there to read the code, and that is no lack. The project names no host, or its
  repository is private and the scan is not on there.
- `unknown`, with `scanned` false: what the scan finds is not known, and the `text` says why. `stands` is as of `host`, and
  is true also where no reading counts, where that of one language does not, or where the last thousand readings go back 7
  days at most and cannot tell, though the next one may end that.

Where the word is `ok`, `stands` is false.

## `honsha outdated --json`

`state` is `ran`, `missing` where git holds a file that names packages and the profile no command that lists what can be
updated, or `nothing` where there is none to update. `commands` holds what each command of the profile gave, in their order:

| Key       | What it holds                                                               |
| --------- | --------------------------------------------------------------------------- |
| `command` | The command, as the profile has it                                          |
| `status`  | What it ended with, or null where it did not run to its end                 |
| `why`     | Why it gave no list, or null: another status than 0 alone is no such reason |
| `lines`   | The first lines that it printed, a hundred at most                          |
| `more`    | How many more there were                                                    |
| `file`    | The file that holds all that it printed                                     |

## `honsha levels --json`

`root`, and for each of `plan`, `code` and `review` its `model`, null where the profile names none, and its `effort`.
Those of `review` are the merged profile's: what the folder's own says of them counts once it is merged.

## `honsha times`

It has no text and takes no option: each line is one object, in the order in which they were kept, 500 at most. `what`
says of what, and a program passes over one that it does not know. Each has `at`, when it ended (ISO 8601), `took`, in
milliseconds, and `platform`, the system and the processor.

- `checks`, a run of the project's checks: `key`, which is `verify`, `commands`, `passed`, and `reused`, true where what
  an earlier run passed was taken, whose `took` it then gives. A run that was stopped with its round is not among them.
- `review`, the reviewers of a round, from its pack to the last of their answers: `change`, `round`, `passed`, whether
  each of them passed it, whatever its checks did, and `findings`, how many by severity (`critical`, `high`, `medium`,
  `low`).
- `publish`, a run that pushed a change, until its push and not what the commands of `publish` took after it: `change`
  and `rounds`, how many.
- The last line may be `{"what":"unread","lines":<n>}`, the lines that could not be read.
