# Architecture

## Key facts

- **Kind**: a plugin of Claude Code: skills, agents, hooks of the session, git hooks and a command-line tool, `honsha`. It is
  a small base and nine modules, eight of which a project can turn off, and one for each host that it knows.
- **Stack**: TypeScript that Node.js 26 or later runs directly, with no build and no package at run time; one file of
  plain JavaScript, `base/start.mjs`; shell for the git hooks and the launchers; Markdown for what a session reads; HTML,
  CSS and JavaScript for the page. pnpm 12 installs the development tools alone. The oldest Claude Code that the README
  names is, by its changelog, the first whose tool that starts an agent takes an `effort`: what else the plugin uses of it
  is older.
- **Entry points**: the events of `hooks/hooks.json`, the skills and the agents that `.claude-plugin/plugin.json` names,
  `honsha <command>` by the launchers of `bin/`, and the git hooks that the plugin places in a clone.
- **Main path**: every start goes through `base/start.mjs`, which checks the version of Node.js and imports `base/cli.ts`
  or a `base/hook-*.ts`. That one reads the project from the nearest `honsha.json` at or above the folder, asks the
  registry for the modules that are on, and has them do the step. It names no module.
- **State**: files alone: in the repository, in git's own folder of its clone, and in `.honsha/` in the person's home.
  `data-model.md` says what each holds.
- **Trust**: whoever runs a session in a repository that holds a `honsha.json`, and what was merged there. A change is
  not trusted, whoever wrote it. It is held to a module, to the guard of a branch and to a check before the publication
  until one that takes it away is merged; its reviewers start as the merged profile says; a vulnerability that its own
  profile accepts is said to be its author's word; and each change of a profile is read for security. Elsewhere the
  plugin does nothing, but refuse an agent of its own that is started with more than the line of its pack. Its guards
  stop a session's mistakes and are no boundary: that is the host's protection of the default branch.

## Structure

- `base/`: what every module may use. `module.ts` is the contract that they keep, and `registry.ts` finds the modules and
  says which are on.
- `modules/<name>/`: a module. `module.ts` is the one file that the others see: it declares what the module gives, and
  loads the rest when it is called. Its code, its tests, its skills, its agents and its cards lie beside it.
- `dev/`: what the work on the plugin runs, and no project. `site/`: the page on GitHub Pages, which `dev/site.ts` builds
  from the README and `docs/reference.md`.

### The modules

1. The base imports no module, and a module imports the base and its own files alone. The tests are exempt.
2. A module is found by its folder: with the folder it goes, and no other line of the code changes.
3. What a module gives to the others it declares under a kind of `base/module.ts`. Whoever uses a kind asks the registry
   for all that is on, and works where none gives it.
4. A line that the code prints names no command of another module that may be off: the module that offers the next step
   says it. Skills and agents may name one: whoever changes a command looks for it there, in every module. A file of the
   base that one module alone uses is that module's.
5. The module of a host is on where the profile's `provider` names it, and `modulesOff` takes no name of one. What the others
   need of a host they ask for through `base/host.ts`, and none names one. What is particular to a host is its module's
   alone, the commands of its program among it: where the profile names another host or none, the plugin does not look at
   that program. Where it is not known which host that is, as where the profile cannot be read or writes the name wrong, or the
   clone does not know origin's default branch, the program of each is held.
6. A module that is off offers no command, checks nothing and says nothing, and its keys stay valid in the profile. The
   start of a session and `honsha doctor` name it: what does not run is never silent.
7. A change that turns a module off is still held to it, until the default branch has the change. So a change that names another
   host is held to the program of both. So is one that names another default branch: the one that counts is what the profile names on origin's own default branch, and in a
   repository with nothing of origin's on the first there of `main` and `master`. The folder's profile says it only where that
   one holds none, as in a project that is joining, or names a branch that is not here (`base/project.ts`). In a project that is
   joining it does not turn off the modules that have a change read, `review` and `security`, until the branch that it names
   holds it. There it is to name the branch that the person said in this clone that they merge into (`honsha.defaultBranch` in
   git's configuration, which `honsha init --branch` writes), and origin's own default one where they said none: git does not
   tell the first from a proposer's own. Where it names another the commands stop, and say what to ask the person. Once the
   branch that they said holds a profile, that counts as the merged one, whatever other branch the change names. So in a project
   with no origin nothing holds a branch that names itself where neither `main` nor `master` holds a profile, and `honsha doctor` says so. A clone
   that does not know origin's default branch, as one whose remote was added by hand, guesses none, unless `main` or `master`
   is the one branch that origin has there: the commands stop until `git remote set-head origin --auto`. While they stop every guard is on, git's hooks among them, and `honsha init` alone goes on, which writes only what is missing. A skill cannot be
   hidden for one project: each opens with the module that it belongs to, and stops where that one is off.

8. What else a change could say of its own reading is held too (`readingFor` in `base/project.ts`): the model and the
   effort of its reviewers are the merged profile's, or the plugin's own where none was merged, and what is found of the
   security stays out of the commits where either profile gives a reason, or the host: the merged one's, else the
   change's own. Where there is no host to ask and the two do not both say who can read the repository, it counts as one
   that anyone can, also where git knows no remote. That not everyone can read it counts where both profiles say it, so a
   change that joins does not say it alone. The checks are the change's own, since what it holds may need them: where they are not the
   merged ones it is said to the reviewers and to the person (`checkedOtherwise` in `modules/quality/settings.ts`).

`dev/shape.test.ts` holds the first two, and the fourth in the scripts alone; `dev/hosts.test.ts` and `dev/without.test.ts`
hold the rest, but for what a skill says.

### The guards

Each stops a mistake, and something gets past each.

- **Edits** (`base/hook-edit.ts`; `flow`): an edit outside a work's branch, on a closed work or before the plan's
  approval; whatever is on, one in git's folder, which a worktree with a profile guards for the main folder too. What a
  shell command writes gets past it, and on Windows a file named through a share.
- **Shell lines** (`base/hook-shell.ts`). The base tells the commands of a line apart (`base/shell-line.ts`), and each module
  judges those of one program: `guards` those of git, a merge into the default branch, a push to it, a forced push, a hook
  skipped, the person's word on the branch that they merge into (`honsha.defaultBranch`) written for them; the module of the
  host those of the host's program, of which each that is not on its list of what a session runs is refused, so a merge, an approval, a change of the settings or of the account, and by the base each that `xargs` starts,
  since the line does not show all its words. A line of PowerShell that names a program
  which is judged is sent to Bash. The line is read as text: one built on purpose gets past it.
- **Commands of the plugin** (`base/cli.ts`; always): one that is the person's alone does not start in a session of Claude Code,
  which it knows by a variable that Claude Code sets.
- **Agents** (`base/hook-agent.ts`; always): an agent of the plugin's started with another pack than the one that waits for
  it, or with more than its line.
- **`pre-push`** (`guards`): a push to the default branch, once the remote has it, and one that is no fast-forward.
  **`commit-msg`** (`guards`): a first line that is not in the form of Conventional Commits. **`pre-commit`** (`security`): a
  commit that adds what gitleaks takes for a secret, unless gitleaks is missing or fails. It and the scan of the commits
  read alike: no `.gitleaksignore`; no setting and no attribute, since git shows the change in a folder made for it, which
  holds the objects and nothing else (`gitApart` in `base/git.ts`); and, as files that a number names, what is added to
  those that gitleaks passes over by their names, as a lockfile, an image or an installed package, the lines
  that hold a NUL, as those in UTF-16, and each text that git takes for binary (`modules/security/passed-over.ts`). A file
  under a new name is read whole. Of what is no text only the lines in UTF-16 are read, and nothing of the sums of Go and
  of gitleaks's own configuration. Where git takes a file of more than 100 MB for binary, the scan says that it was not
  read. Of what they find, both show the name of the value alone. `--no-verify` gets past the
  three.

- The shell guard and `pre-push` stand on the default branch that the folder's profile names, and on each that a change to
  it cannot move: the one that a remote names as its default, or `main` and `master` where the clone does not know it, be they here or not, the
  one that the person said that they merge into, and what the profile on any of these names.
- A profile that another key makes invalid switches no guard off: each reads the keys that it needs alone. In a worktree
  whose branch holds no profile, the shell guard stands on that of the repository's main folder. In a folder inside a
  repository, both guards of a session's tools stand on the profile at the repository's top, whatever one below it says.
- A guard that is given an input that is no JSON object refuses the call, and has the session tell the person. A hook
  that fails by itself stops nothing, and its error is shown.
- Where a repository has a git hook of its own in one of the three places, the plugin touches nothing and the person
  chooses, by `honsha init --hooks`. Where git looks for the hooks elsewhere (`core.hooksPath`), the plugin writes nothing.

- A session reads what the plugin prints, and whoever makes a branch chooses its name, which may be a sentence: it is shown
  as code, on one line and cut (`shownBranch` in `base/text.ts`). A path from the repository's root, which a commit names
  as it likes, is code too, and quoted where git would quote it (`asPath`). What others wrote on the host, in a database
  or in what a package manager reads, as the title of an alert, the name of a package or a line of the list of what can
  be updated, is shown as code and cut (`asData`), and so is the error of the host's program.

What the host has to enforce, `honsha doctor` says as far as it can see, and `honsha host apply` puts right, from the
person's terminal alone. A host's module reads and writes each setting (`Settings` in `base/module.ts`), and `modules/setup/`
says which ones the plugin wants. It can only tighten what the host holds to.

## Flows

- **A change in a work** (`flow` on): `honsha work new` opens the file and the branch, `honsha work plan` says what the
  plan lacks, and the edits wait for its approval. The review follows, then `honsha work check` and `honsha work close`,
  which writes the review and the verification down, commits and pushes the branch. The person merges, and
  `honsha work clear` takes away what the work left and runs the commands of `publish`: those of the profile that was
  merged, once for a merge, and only in the clone where the work was closed.
- **From the pull request to the merge** (`modules/flow/wait.ts`): where the plugin knows the host, the session runs
  `honsha work wait` in the background and ends its turn. It asks the host each minute, and after an hour every five, and
  ends once the pull request is merged or closed, or a check of its last commit failed and none runs any more: Claude Code
  then wakes the session, which the command tells what comes next. A failure is told once for a commit. It ends by itself
  after a day, or after an hour in which the host gave no answer. What a session corrects after a failed check waits for no
  yes, as long as it stays inside the approved plan.
- **A change without a work** (`flow` off): the change is the commits that the default branch, as origin has it, does
  not hold, and `honsha review ask` keeps what the person asked. With `guards` off too, `honsha publish` pushes it to
  the default branch as one commit, only where the checks and the last round passed on that very commit, and then runs
  the commands of `publish`. It stops where a commit of the change has another author than git gives here, by the
  address: what others wrote goes out by a branch that the person merges. Where the profile names checks of the host
  (`publishChecks`), that one commit goes first on a branch of its own, `publish/<commit>`, and the default branch moves
  to it once they passed there (`modules/review/on-host.ts`). Only what someone with the right to write began counts,
  where the host tells it. A check that the change takes out of the profile is asked for still. With `guards` on, the
  session pushes a branch and the person merges.
- **The gates** (`base/gates.ts`): each module gives its own. Secrets and known vulnerabilities come before anyone reads the
  change; the project's checks and the coverage run while the reviewers read; the end passes the change through all of
  them. What the project's commands passed counts for the same files, commands and system, so the end does not run it
  again; the scans run each time, since what a database knows changes with no commit.
- **A review**: `honsha review` builds a pack and prints the one line that each reviewer starts from, and
  `honsha review checks` runs the checks on the same commit meanwhile. The hook of the agent's end keeps the answer,
  `honsha review record` reads it, and the round passes where every reviewer and the checks did. Once all have answered and
  one of them failed the change, it stops the checks that still run and waits for their end: the next round runs its own,
  so a check that would have failed too is seen a round later. After each that fails, the command has the session look
  again at its own corrections before the next. At each third one in a row it has the session stop and ask the person
  whether the change is made smaller, goes on or is given up. Nothing keeps their answer: a round that follows is the sign
  of it, and the next stop comes three failed rounds later.
- **An assessment** goes as a review does, on the whole project, in a change that holds its reports: `honsha assess`, then
  `honsha assess record`. **A review of the upkeep** has the session judge the lines of `honsha upkeep`, which each module
  gives. Only the person starts one. Its skill, and no command, has it end: three corrections at most, each of which stops
  at its third round that fails, and what remains waits for the next one.

## Decisions

- No package at run time, and no build: installing the plugin from its repository is enough.
- Every commit of `main` is a version, and `main` takes only a pull request that the pipeline passed and the person merged.
  `honsha work clear` then brings the copy installed on their machine to it (`publish` in `honsha.json`). For whoever else
  installed the plugin, the start of a session asks its repository for the last commit, once a day and for six seconds at
  most, and only says that there is a newer one: the update is theirs to run.
- The plugin uses itself on its own repository in the version that is installed, which was merged before: a change
  never approves itself.
- The plugin names no technology of a project, no model, no person's project and no machine, and knows of no program that
  uses it. Of what crosses projects it reads the folders of lessons that the person shares, and writes in none from
  another project.
- The steps that need no judgement are commands, and the commands that check a change take no option: nothing skips a
  review or accepts one that failed.
- The reviewers and the assessors read a pack that a command builds, and never the session's account of the change. What the
  pack quotes, of the change or of the person, stands behind `>` or as code, so that none passes for the plugin's; and it names
  the symbolic links of the commit, for nobody to open one (`base/pack.ts`).
- With `flow` on, the person approves a plan and merges: between the two a session goes on by itself, whoever can read the
  repository. Before the push it waits for their yes again where the change holds or answers what others wrote. In a
  repository that anyone can read, or of which nothing says who can, it waits too where no scanner read for secrets all the
  commits that it sends, where the change corrects a hole that the default branch has now and that somebody else could use
  against the project or whoever runs that version, and where the work holds what was found of the security, or the close
  would write it there. What changed in what the work asks since its plan was approved waits for no yes: the session shows
  it to them with the change that waits for the merge. `honsha work check` finds by itself what changed, what no scanner
  read and what the close would write. The rest the session judges, by the lines that the check prints: no file says that a
  change corrects a hole, since the push would show it. Their yes is not proved: what enforces it is the host.
- What the plugin reads of a repository by itself it reads through no symbolic link, which may lead out of it.
- The commands of the profile run in `sh` on every system.
- A start of a program costs about a tenth of a second on Windows, and a session waits for each: what git answers on the
  commits and the refs is asked once in a process, until it starts a program that may change them (`reading` in
  `base/programs.ts`).
- A command asks the host each thing once, and two things at the same moment at most: GitHub takes a hundred at once from
  one account, whatever it runs, so twenty projects can be read side by side by two commands each. Where it refuses for a
  limit, nothing more is asked until it can be, since GitHub may ban who goes on. No answer is kept for another command: it
  would say who may do what, and a setting as it was before it was changed.
- The code waits for each program that it starts, and is written so. Where two are to run at the same time, a thread starts
  them and the command waits for it (`base/beside.ts`).
- What asks the network has a limit of time, and counts then as failed. The checks have none: the person decides. The wait
  for the person's merge has its own.
- A command of the profile ends, with what it started, where the `honsha` that waits for it is ended (`base/supervise.ts`).
  What began a session of its own goes on, and what runs as another user, as by `sudo`. So does, on Windows, what a
  program of Windows left running as it ended, and on macOS what began a group of its own, as `timeout` does.
  A command that has another one's checks end writes a file that these look for, and ends no process by its number, which
  may be another program's by then.
