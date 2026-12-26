# Architecture

## Key facts

- **Kind**: a plugin of Claude Code: skills, agents, hooks of the session, git hooks and a command-line tool,
  `honsha`. It is a small base and nine modules, eight of which a project can turn off, and one for each host that it
  knows.
- **Stack**: TypeScript that Node.js 26 or later runs directly, with no build and no package at run time; one file of
  plain JavaScript, `base/start.mjs`; shell for the git hooks and the launchers; Markdown for what a session reads; HTML,
  CSS and JavaScript for the page, which a browser runs. pnpm 12 installs the development tools alone: TypeScript 7,
  oxlint, knip and Prettier.
- **Entry points**: the platform starts the hooks of `hooks/hooks.json` on the events of a session, loads the skills and
  starts the agents that `.claude-plugin/plugin.json` names; the session runs `honsha <command>`, by the launchers of
  `bin/`; git starts the hooks that the plugin places in a clone.
- **Main path**: every start goes through `base/start.mjs`, which checks the version of Node.js and imports
  `base/cli.ts` or a `base/hook-*.ts`. That one reads the project from the nearest `honsha.json` at or above the folder,
  up to the top of the repository or worktree that holds it. It asks the registry for the modules that are on, and has
  them do the step. It names no module. A profile in a folder inside its repository is refused by the commands and at the
  start of a session; the guards of the edits and of the shell stand on it all the same.
- **State**: files alone: in the repository, in git's own folder of its clone, and in `.honsha/` in the person's home.
  `data-model.md` says what each holds.
- **Newer versions**: each commit of the default branch is one. The start of a session in a project that has joined asks the
  repository that the manifest names for its last commit, once a day and for six seconds at most, and `honsha doctor`
  whenever it runs. They only say it: the update is the person's to run. A clone asks nothing.
- **What takes long is said**: the checks that took more than three minutes, or twice what the last runs of the same commands
  took on the same system. `base/times.ts` keeps the times and says it, in the output
  of the command. It stops nothing: the session looks for the cause, and the person decides.
- **Limits of time**: a git that asks origin is stopped after two minutes, a push after fifteen, and a scan after ten: each
  counts then as one that failed. The `pre-commit` hook has none: whoever commits stops it.
- **What git answered**: a question on the commits and the refs is asked once in a process, until the process starts a
  program that may change them, be it a git that writes, a scanner or a command of the profile, or one that goes on beside
  it: `reading` in `base/programs.ts`, by which `base/git.ts` asks. What is read of the folder is asked each time, and all of it again after
  the gates. On
  Windows a start costs about a tenth of a second, and a command and its tests wait for each.
- **A command that is interrupted**: a command of the profile ends, with what it started, where the `honsha` that waits for it
  is ended, and on Windows where what launched `honsha` is: a process of its own sees to it (`base/supervise.ts`), since
  `honsha` waits with nothing else running. That process does not descend from `honsha`, or it would be ended with it. The
  container of `dev/linux.ts` is no program of the machine: it ends by itself, as its tests end or after fifteen minutes.
- **Trust**: whoever runs a session in a repository that holds a `honsha.json`. Elsewhere the plugin does nothing, but
  refuse an agent of its own that is started with more than the line of its pack. Its guards stop a session's mistakes
  and are no boundary: that is the host's protection of the default branch. The checks run the code of a change before
  anyone read it: whoever has a change of somebody else reviewed reads it first.

## Structure

- `base/`: what every module may use, and the contract that they keep. `module.ts` is the contract, and
  `registry.ts` finds the modules and says which are on.
- `modules/<name>/`: a module. `module.ts` is the one file that the others see: it declares what the module gives, and
  loads the rest when it is called. Its code, its tests, its skills, its agents and its cards lie beside it.
- `dev/`: what the work on the plugin runs, and no project: the trials with a model, the test of the packages' age, the
  scans of the plugin's own repository, its tests in a Linux container, and the tests that hold the shape of the whole.
- `site/`: the page of the plugin on GitHub Pages. `dev/site.ts` builds it, and `.github/workflows/page.yml` publishes it.
- `bin/`, `hooks/`, `.claude-plugin/`: the launchers, the events that start a hook, the manifest and the marketplace that
  this repository also is.
- `evals/`: cases that give a session with the plugin one request, and judge where it stops.

### The modules

The [README](../../README.md#the-modules) says what each one does, and a test holds it to the modules that there are.
The full list of each one's competences is in its `module.ts`.

1. The base imports no module, and a module imports the base and its own files alone. The tests are exempt.
2. A module is found by its folder: with the folder it goes, and no other line of the code changes. A profile that names
   it under `modulesOff` drops the name.
3. What a module gives to the others it declares under a kind of `base/module.ts`: commands, keys of the profile, lines of
   the start context and of the doctor, guards, git hooks, gates, reviewers, assessors, and the rest that the file
   says. Whoever uses a kind asks the registry for all that is on, and works where none gives it.
4. No text of a module sends a session to a command of another. The next step is said by the module that offers it.
5. The module of a host is on where the profile's `provider` names it, and `modulesOff` takes no name of one. What the others
   need of a host they ask for through `base/host.ts`, and none names one. The guards alone ask every host, whichever is on,
   so that a wrong `provider` lifts none. `docs/hosts.md` says how another is made, and `dev/hosts.test.ts` tries each.
6. A module that is off offers no command, checks nothing and says nothing. Its keys stay valid in the profile.
7. The start of a session and `honsha doctor` name the modules that are off: what does not run is never silent.

`dev/shape.test.ts` holds the first two, and `dev/without.test.ts` carries a change from its beginning to its end with
each module off, and starts the plugin with each one's folder gone.

`"modulesOff": ["lessons"]` in `honsha.json` turns a module off. A change that turns one off is still held to it until
the default branch has it. A skill cannot be hidden for one project: each opens with the module that it belongs to, and
stops where that one is off. An agent of a module that is off is refused as it starts, and its git hooks leave the clone
with the next session, `honsha doctor` or `honsha publish`.

### The guards

| Guard                              | Module     | What it stops                                                                                                                                                                                                                                                                                                                                            | What gets past it                                                     |
| ---------------------------------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Edits (`base/hook-edit.ts`)        | `flow`     | an edit outside a work's branch, on a closed work, or before the plan's approval; whatever is on, one in git's folder                                                                                                                                                                                                                                    | what a shell command writes; on Windows, a file named through a share |
| Shell lines (`base/hook-shell.ts`) | `guards`   | of the host's program, each command that is not on the host's list of what a session runs: a merge, an approval, a change of the settings or of the account there; a push to the default branch, a forced push, a hook skipped, a command that is the person's; of PowerShell, each line that names git, that program or `honsha`, which is sent to Bash | a line built on purpose: it reads the command as text                 |
| Agents (`base/hook-agent.ts`)      | the base   | an agent of the plugin's that starts with another pack than the one that waits for it, or with more than its line                                                                                                                                                                                                                                        | an agent that is not the plugin's                                     |
| `pre-push` (`modules/guards/`)     | `guards`   | a push to the default branch, once the remote has it, and a push that is no fast-forward                                                                                                                                                                                                                                                                 | `--no-verify`                                                         |
| `commit-msg` (`modules/guards/`)   | `guards`   | a first line that is not in the form of Conventional Commits                                                                                                                                                                                                                                                                                             | `--no-verify`                                                         |
| `pre-commit` (`modules/security/`) | `security` | a commit that adds what gitleaks takes for a secret                                                                                                                                                                                                                                                                                                      | `--no-verify`; gitleaks missing or failing                            |

- The shell guard and `pre-push` stand on the profile's default branch and on the one that a remote names as its default.
- A profile that another key makes invalid switches no guard off: each reads the keys that it needs alone.
- A guard that is given an input that is no JSON object refuses the call, and has the session tell the person. A hook
  that fails by itself stops nothing, and its error is shown.
- On a Node.js that is too old, in a project, the start hook tells the session and every edit is refused.
- In a worktree whose branch holds no profile, the shell guard stands on the profile of the repository's main folder,
  since the worktrees of a repository share its branches, its remotes and its hooks.
- Where a repository has a git hook of its own in one of the three places, the plugin touches nothing and the person
  chooses: `honsha init --hooks replace` puts the plugin's there, `--hooks integrate` keeps theirs beside it, as
  `pre-push.own`, and runs both. Where git looks for the hooks elsewhere (`core.hooksPath`), the plugin writes nothing.

What the host has to enforce, `honsha doctor` says as far as it can see: the settings of the repository, who can read it,
and a pipeline that runs the project's checks. It asks through the module of the host; of one that has none it says what
the person sees to. A host's module reads and writes each setting (`Settings` in `base/module.ts`), `modules/setup/` says
which ones the plugin wants and in which words, and a module that has every change go in by a pull request declares it
(`pullRequests`). `honsha host apply` writes them, from the person's terminal: a command says that it is theirs alone
(`persons`), and the shell guard refuses it. With `guards` off nothing does. It can only tighten what the host holds to.
Where a host shows a thing to an administrator alone its module says so (`shownTo` in `Unknown`), and that run notes
what it saw for the sessions of the clone (`modules/setup/host-seen.ts`). A session can write that note, as all that is in git's folder: it tells
the person how things stood, and no gate and no guard reads it.

## Flows

- **Joining**: `honsha init` writes the profile, the documents of `docs/project/` as templates and the git hooks, each
  only where it is missing. `honsha host` then says what the person puts right on the host.
- **A change in a work** (`flow` on): `honsha work new` opens the file and the branch, from the default branch as the host
  has it. `honsha work plan` says what the plan lacks and which open works write the same paths; the edits wait for its
  approval. The review follows, then `honsha work check` and `honsha work close`, on the person's yes where anyone can
  read the repository, or nothing says who can. The close writes the review and the verification down, commits and pushes
  the branch. The person merges, and `honsha work clear` takes away what the work left.
- **A change without a work** (`flow` off): the change is the commits that the default branch, as origin has it, does not
  hold, and it is named after the branch and the commit that it was begun on. Where it goes out by its branch, its pack holds
  the patch of each commit too, since a branch that is pushed sends each out as it is. `honsha review ask` keeps what the person asked, and the review
  reads the change against it. With `guards` off too, `honsha publish` pushes the change to the default branch, only where
  the checks pass and the last round passed on that very commit, and then runs the commands of `publish`, where the folder
  still holds what went out and nothing else: elsewhere it says that they did not run, and ends with an error. It goes out as
  one commit, with the files of the one that was judged and the first line of what was asked as its message. The branch
  here follows once the push succeeded, and a run that did not learn of its push finds it out the next time. With `guards`
  on, the session pushes a branch and the person merges.
- **The gates** (`base/gates.ts`): each module gives its own: secrets, known vulnerabilities, the project's checks,
  and coverage. The first two come before anyone reads the
  change; the checks and the coverage run while the reviewers read; the end passes the change through all of them. The first that
  fails stops the step. What the project's commands passed counts for the same files, commands and system, so the end does
  not run again what the review ran; the scans run each time, since what a database knows changes with no commit.
- **A review**: `honsha review` builds a pack and prints the one line that each reviewer starts from. `honsha review checks`
  runs the project's checks on the same commit meanwhile, in the background. The hook of the
  agent's end keeps the answer, `honsha review record` reads it, and the round passes where every reviewer and the checks
  did. A round that fails is followed by another once the
  change is corrected. There is no limit of rounds: after three that fail in a row, the command has the session look at
  the approach again.
- **An assessment**: `honsha assess` runs the scans, builds a pack for each assessor and opens the change that will hold
  the reports; `honsha assess record` writes them from the answers and commits them.
- **A review of the upkeep**: `honsha upkeep` prints a line for each thing that a review looks at, gathered from every
  module, since the commit that the last review read; `honsha upkeep record <commit>` keeps that the review of that
  commit is done. The session
  judges, by the skill `honsha:upkeep`, and nothing starts a review but the person.
- **What a change does to the packages**: `honsha dependencies` compares the packages before and after, as OSV-Scanner
  names them, and names the other branches that change a file of dependencies. It moves no ref of origin's, and refuses
  nothing. `honsha outdated` runs the project's own commands that list what can be updated.

### What other programs read

A program may run `honsha doctor`, `honsha upkeep`, `honsha outdated`, `honsha levels` and `honsha times` in a project
and read what they print. One that has to change nothing there runs `honsha doctor --read-only`: a git hook that the
other would place it says is `missing` or `old`, and it says the rest as the other does. It does not run `honsha outdated`,
which runs whatever commands the project's profile names and keeps what they print in git's folder: whoever can change
that profile then has a command run by whoever runs the program, with nobody looking. These forms are kept for it: a
change of one breaks whoever reads it, so the commit that makes it says so in its first line, as `feat!: …`. Each test
that holds one says so.

- The headings `On this machine:` and `In this project, <root>:`, the root with forward slashes, and the doctor's
  sentence that opens with `No project to look at:`.
- Every line of `honsha times`: one JSON object, in the order in which they were kept, 500 at most. `what` says of what,
  and a program passes over one that it does not know. Each has `at`, when it ended (ISO 8601), `took`, in milliseconds,
  and `platform`, the system and the processor. `checks`, a run of the project's checks: `key`, which is
  `verify`, `commands`, `passed`, and `reused`, true where what an earlier run passed was taken, whose `took` it
  then gives. `review`, the reviewers of a round, from its pack to the last of their answers: `change`, `round`,
  `passed`, whether each of them passed it, whatever its checks did, and `findings`, how many by severity (`critical`,
  `high`, `medium`, `low`). `publish`, a run that pushed a change, until its push and not what the commands of `publish`
  took after it: `change` and `rounds`, how many. The last line may be `{"what":"unread","lines":<n>}`, the lines that
  could not be read.
- Every other line of `honsha doctor`, `honsha upkeep` and `honsha levels`: a word of eight small letters at most, two
  spaces or more, and the text. The doctor's words are `ok`, `missing`, `old`, `off`, `wrong` and `unknown`; those of
  `upkeep` are `ok`, `off`, `unknown`, `wrong`, `double`, `old`, `open`, `left`, `finding`, `held`, `hole` and `lesson`. A line
  that opens with `ok` or `off` names nothing to do.
- The openings of the doctor's texts on the machine: `git`, `gh`, `gitleaks` and `osv-scanner`, with a space and a
  version after them, or with a colon where the tool is missing; `the plugin: `; and
  `whether a newer version of the plugin `.
- Those on a project: `the security assessment`, `the quality assessment` and `the review of the upkeep`, in one line
  each; and, in a line `off`, `` the module `<name>` ``. A line `off` of `upkeep` opens so too: nothing of what that
  module says there was looked at, which is not that nothing was found.
- The text of a `hole`: `<package> <version>, <vulnerability> (<severity>): `, the vulnerability by its `MAL-` name
  where it has one; or `<vulnerability> in <package>: the scan does not find it any more, `; or, where the scan read
  nothing, a text that opens with `dependencies`. Where it found none, an `ok` line opens with
  `no dependency has a known vulnerability`.
- Where the profile names a host (`provider`), a `hole` of a package holds, after the versions that correct it, who saw it: the
  scan of the folder, the warnings of the host, which are of the default branch, or both. Where both did, it has the
  versions that either names, and the graver severity. The version of the package is `unknown` where the host alone did,
  since it does not say it. What the host did not say is a line `unknown` that opens with `what ` and has
  `warns of in the dependencies:` and why: with it, that none was found is of the scan alone. Where the warnings are off, the
  why opens with `they are off there`.
- The lines of `honsha outdated`, where the profile names a command: for each, `ran` or `wrong`, spaces and the command
  between backquotes, and under it the first lines that it printed, each after two spaces: a hundred at most, and where there were more, one of the
  plugin's own, `  and <n> more, in the file that the last line gives`. The last line is an `ok` that
  ends with a file for each command, in their order, which holds all that it printed. Where it
  names none, one line: `missing`; or an `ok` that opens with `no file of dependencies `, where git holds none of the names
  that `base/manifests.ts` has, or only settings of a package manager, which bring no package in by themselves. It says nothing of any other.
- The line of a lesson in `upkeep`: `lesson`, spaces, the topic, a comma, a space and the text.
- The first word of each line of `honsha levels`: `plan`, `code` or `review`.
- The status of each command: 0 where its lines were said. On stderr, `honsha: ` opens every error, and
  `honsha: "<words>" is not a command.` says that the plugin has no such command.

## The page

`dev/site.ts` makes the page from the template in `site/` and from what is written already: the declarations of the
modules, and the tables of the README and of `docs/reference.md`, by their headings and the order of their columns. What
is said nowhere else is `site/path.json`: the steps of a change, and what each module does at each. A new module goes in it.

- The build stops where a module, a command, a skill or an agent has no words, and `dev/site.test.ts` runs it.
- To know a plugin's declarations is to run its code. The pipeline runs the other plugin's in a job by itself, which prints
  them, and the job that makes the page takes them as data, and stops where it is given none.
- Every text is escaped as it goes in. The page loads nothing from another address, and its policy
  (`Content-Security-Policy`) refuses it; its typeface lies in `site/fonts/`, with its licence.
- Without its script the page shows everything, one thing below the other. What the map says with modules off is in
  `site/map.js`; `site/page.js` shows it. `dev/page.windows.test.ts` visits the page in the browser that the machine has, in a wide window and in a small one, and is
  skipped where it has none, but in a pipeline. How the page looks no test says: whoever changes that looks at it, on a
  small screen and in both themes, in what `node dev/site.ts <the other plugin's folder> coverage/site` writes, served by
  any local server.
- `.github/workflows/page.yml` publishes it at every push to the default branch, and `page-daily.yml` once a day, because it
  shows another repository too. GitHub disables a workflow with a schedule after sixty days with no activity in the
  repository: it is one by itself, so that the pushes go on publishing.

## Decisions

- No package at run time, and no build: installing the plugin from its repository is enough.
- Every commit of `main` is a published version, `honsha publish` makes each change one, and `honsha doctor` says which
  one runs. Nothing is tagged.
- The plugin uses itself on its own repository in the version that is installed, which is the last one published: a change
  never approves itself. `CLAUDE.md` says how it is changed.
- The plugin is neutral: it names no technology of a project, no model, no person's project and no machine. It
  works alone, and knows of no program that uses it. Of what crosses projects it reads the folders of lessons that the
  person shares, and writes in none from another project.
- The steps that need no judgement are commands, and the commands that check a change take no option: nothing skips a
  review or accepts one that failed.
- The reviewers and the assessors read a pack that a command builds, and never the session's account of the change.
- With `flow` on, the person approves a plan and merges: between the two a session goes on by itself, but for a push to a
  repository that anyone can read, or of which nothing says who can. Their yes is not proved: a session is told to wait
  for it, and what enforces it is the host, where they merge.
- What the plugin reads of a repository by itself it reads through no symbolic link, which may lead out of it.
- The commands of the profile run in `sh` on every system, so that one written once reads alike on each machine.
- A worktree's folder is deleted by Node.js, which follows no link: on Windows git's own removal follows a junction out
  of the worktree and deletes what it finds there.
