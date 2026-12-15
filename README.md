# Honsha

A Claude Code plugin that gives every repository the same way of working: a small start context, a workflow from intent
to verified change, reviewers that read a change with a fresh context, lessons that are written down once, and a shared
core of practice. It acts only in a repository that holds a `honsha.json`, and judges a worktree of one by the profile
that the worktree itself holds: a worktree of a branch without one, like another repository, that lies in a project's
folder is no part of that project. There only the shell guard, and a guard that cannot read its input, stand on the
profile of the repository's main folder, whose branches, remotes and git's own folder the worktree shares. Its own
scripts run on Node.js 26 or later, which the machine of whoever uses it needs, whatever the language of the project.

It is being built step by step. This file names only what exists.

## What exists

- **The start context.** When a session starts in a repository that has joined, it receives the first principles
  (`core/first-principles.md`), four rules and the project's profile. A test keeps it under 2,000 characters with
  every line that can enter it at its longest, and with the two names that a profile gives it as long as a profile may
  hold them: a default branch of 30 signs and a language tag of 10.
- **The workflow.** The skill `honsha:work` (`skills/work/SKILL.md`) takes a request to a change that the person can
  merge, in one of three lanes: quick, standard, planned. It stops for the person three times: on the lane, on the plan,
  and before the work is closed. Two of the stops have a script behind them: no file but the work's own is edited
  before the plan's approval is in it, and `honsha work close` runs only on a message that the person wrote after
  `honsha work check` passed on that very commit: a hook notes each message as it comes, the close takes for theirs
  only one that the session's transcript says a person typed, and no command can write it. The steps that need no
  judgement are the commands below.
- **One file for each work.** `docs/work/<number>-<slug>.md`, from `templates/work.md`: intent, scope, acceptance
  criteria, plan with its approval, outcome. The quick lane's file holds the intent and the outcome alone. Its branch
  is `work/<number>-<slug>`.
- **The reviewers.** In the standard and planned lanes a change is read by an agent that starts with a fresh context
  (`agents/reviewer.md`), and by a second one (`agents/security-reviewer.md`) in the planned lane, when a path shows a
  sensitive change, and when the profile lists it. They read a pack that a command builds: the commit, the diff, the
  criteria and the plan as the person approved them, the first principles: for a work whose file lacks its intent, its
  scope, its criteria, its plan or the approval, `honsha review` builds no pack. They see neither the conversation nor
  the author's account, and they cannot write. The pack also shows what the work asks now and did not when its plan
  was approved, read from the first commit that holds the approval, and so does `honsha work check` to the person
  before they say yes: a criterion that was worded afterwards to fit what was built is seen. A hook holds the session
  to starting each with the one line that names its pack, and another keeps a reviewer's answer as the agent gives it,
  for the command that records it: the author of a change carries no verdict on it. The author corrects and asks again
  by itself; it goes to the person when a correction leaves the scope, a contested finding is confirmed, three rounds
  have failed, or a grave hole was there before the change. The rounds are kept in `.git/honsha/review/`; the work's
  file receives one line for each and what the last one left open. Where the profile says that anyone can read the
  repository (`public`), of what the security reviewer left open it receives the count alone: the report stays on the
  machine that made the review.
- **The agents' model and effort.** The plugin names no model. Its reviewers and assessors have a level, `strong`:
  they run on the session's model, and at the effort that their own files ask for, `high`, unless the machine says
  what that level is:
  `honsha levels set strong model <a model>` and `honsha levels set strong effort <an effort>`, each with a name that
  the platform takes for an agent's, and `honsha levels unset strong model` or `effort` to go back. It holds for
  every project on the machine, and is kept in `.honsha/levels.json` in the person's home. The hook that starts an
  agent passes both on, and `honsha levels` and `honsha doctor` say what they are. The two commands that change them
  are the person's to ask for, as they say of themselves: a session that ran one on its own would choose who reads
  its work, and no hook stops it.
- **The hub.** A folder of the machine for what the person's projects have in common. `honsha hub <folder>` names
  it, and refuses what is no folder, the plugin's own `.honsha`, and a folder inside the plugin or inside a project,
  since the hub is a folder of its own beside them; `honsha hub` and `honsha doctor` say where it is,
  and whether the folder is still there. The path holds for every project on the machine and is kept in
  `.honsha/hub.json` in the person's home: it is a fact of one machine, and so it is never in a profile, which is
  committed. Naming the hub is the person's to ask for, as the command says of itself, and no hook stops a session
  that does it on its own. The plugin reads from it the lessons that hold for more projects than one, and writes
  nothing in it from a project.
- **One way through.** The commands that check a work take no option: nothing skips a review, accepts one that failed,
  or grants one more round. After three failed rounds `honsha review` refuses the next until the person has written in
  the session, or another session has relayed a word of theirs written since (below), which a hook of their own
  message records. The platform starts that hook for messages that no person
  wrote too, and tells it of none who wrote it: it writes that in the session's transcript, after the hook has run. So
  the hook notes the message, and the commands that need the person's word read its line in the transcript, which
  says where it came from. Only one that the transcript says a person typed is theirs: the notice that an agent or a
  command of the session's own has finished, or what another session sends, is not, and neither is a prompt that a
  session scheduled for itself, nor the brief of a session that another started: the transcript writes no origin of
  theirs, and a turn that the person did not start, so it alone tells them from the person's. A line that names
  neither is not known, and is never taken for theirs. The quick lane, which has no review, cannot close a change of
  a file that is read for security, and a work whose review has begun cannot move to it. A report that says "pass"
  and names a finding of medium severity or more in the change counts as a failed one.
- **The word relayed.** The person may talk to one session of the machine and answer there what another waits on.
  The first runs `honsha relay` after their message, and puts the line that it prints, `relayed-word <id> <path>`, in
  its message to the second: it names the line of their message in the first session's transcript. In the second,
  the plugin takes that message for their word only where that transcript lies beside the second's own, says that a
  person wrote the message, after the check that made the commit ready (or after the last failed round), and the
  message names the work: its number in four digits, or that of the backlog entry that it carries out. What another
  session says is still never the word by itself, nor is the line in an agent's report; a relay whose message cannot
  be read yet is read again, and the close says that, or which check refused one. The hook of a message records which
  transcript its session writes, and the command reads it by the id that the platform sets in the session's shell,
  `CLAUDE_CODE_SESSION_ID`. A plan's approval may come so too: the session writes the words that it relays, and the
  plugin checks them no more than an approval given in the session.
- **Lessons.** What a work paid to learn is written down in a fixed form, three lines: the symptom, the cause, what
  to do. The project's lessons are files of the repository, `docs/lessons/<topic>.md`, committed with the work that
  learnt them. The machine's lessons, for what is true of the tools here and of no project, are written from any
  project into `.honsha/lessons/` in the person's home, and every project of the machine reads them. The hub's
  lessons, for what holds for more projects than one, are files of the hub's repository, `lessons/<topic>.md`, and
  a machine that names no hub has none: every project reads them, and `honsha lesson add hub` writes one only in
  the hub's own repository, with a work of it, as a project's lesson is written in its own. A session that works
  on a project writes nothing in the hub. A topic holds ten lessons at most, and a field 300 characters: a full
  topic is rewritten before it grows. The session's start says that there are lessons, and `honsha work new` shows
  a work the lessons that hold a word of its name, five at most, so that nobody has to remember to look. What
  leads a lesson to the hub is the person: on a machine that has a hub, `honsha work check` names the lessons
  that the work wrote, and the session says which would hold for other projects too, of those that the hub does
  not hold already. `honsha lesson add project` says when the hub holds the same symptom already, and
  `honsha doctor` names the topics of the hub's lessons and what is wrong with a file of them, as a hand may
  leave it.
- **The practice.** Beyond the first principles, which every session starts with, the plugin holds two short cards
  for every project (`core/code.md`, `core/security.md`) and an index of when to consider what (`core/index.md`): the
  rest of good practice is not written out, only named with the case in which it is due. None of this enters the
  start context: `honsha topics` prints it on request, and a review's pack carries the cards to the reviewers.
- **The assessments.** A review reads one change; an assessment reads the whole project, when it has just joined and
  when the person asks for it (the skill `honsha:assessment`): its security, the quality of its code against the
  plugin's practice, or both. It is a work of the quick lane whose one change is the reports,
  `docs/security/assessment.md` and
  `docs/quality/assessment.md`, which the person merges. A command opens the work, runs the scans and builds a pack for
  each; agents with a fresh context and no write access (`agents/security-assessor.md`, `agents/quality-assessor.md`)
  read the project from them; a second command writes each report from its agent's answer and, after the last,
  commits them with the work's outcome. Nothing is corrected in that work: each correction is a work of its own. The
  session's start says when the project was never assessed, or when a last report is older than the profile's
  `securityAssessmentDays` or `qualityAssessmentDays`, and `honsha doctor` says how each last report stands, with or
  without a session. Both take, of the report in the folder and the one on the default branch, the one of the later
  day: a branch cut before an assessment was merged does not hold its report, and a default branch that is behind its
  host's does not hold it yet. Where the profile says that anyone can read the repository (`public`), the security report that
  is committed counts the findings and holds none of them: the whole one stays on the machine that made it, inside
  git's folder.
- **The scans.** Tools that the plugin does not carry: gitleaks reads commits for secrets, and OSV-Scanner reads the
  project's dependencies for known vulnerabilities, from the lockfiles and manifests of any language (npm, pnpm,
  Maven, Gradle, Python, Go and more). It asks the OSV database, and so sends it the names and versions of the
  dependencies. An assessment scans the whole history and all the dependencies. A work is scanned too, in every lane:
  `honsha review` and the check before a close read its own commits for secrets, and a secret keeps it from closing,
  whatever a later commit removes; where it changes a file that names dependencies, they are scanned as they are with
  the change and as they were before it, and a known vulnerability that the work brings in keeps it from its review
  and from closing. It goes on when a version that corrects it is taken, or when the person takes the vulnerability:
  on their yes the session writes it in the profile (`acceptedVulnerabilities`) with their words, and from then on it
  is only reported: an assessment says how each one that the person took stands, still there, corrected by a version
  now, or gone. What the project held before the work, in that package at any version, blocks nothing. A scanner
  that is missing is said, in the report or in the work's verification, and blocks nothing; one that does not run to
  its end blocks, since nothing is known. What a scanner printed stays in git's folder. `honsha doctor` says what is
  missing on the machine and how the person installs it: the plugin installs nothing.
- **The coverage of the lines that a work adds.** Where the profile asks for it, a work is held to a coverage on the
  lines that its change adds. A command of `verify` writes a coverage report in LCOV, with whatever tools the project
  has, the profile names the file (`coverageReport`), and the tests must run nine in ten of the added lines that the
  report counts, or the share that the profile sets (`coverageMinimum`): under it `honsha review` builds no pack and
  the work does not close, in any lane. The report of an earlier run is removed before the checks run, so only theirs
  counts, and the review's pack names the lines that no test runs. No option skips it: the profile is the one place
  that sets it, and a change of the profile is always read for security. `honsha doctor` says whether the project has
  it, and which key turns it on.
- **The edit gate.** A hook refuses the session's edit of a project's file outside a work's branch, on a closed work,
  and in the standard and planned lanes until the plan is approved; the work's own file is always open. Git's own
  folder, where the commands keep the reviewers' verdicts, is never the session's to edit. It judges the edit tools
  alone, so it stops a mistake: what a shell command writes gets past it.
- **The shell guard.** A hook refuses the session's shell command that would do what is the person's alone:
  `gh pr merge` and a merge asked of `gh api`, the approval of a pull request, a merge into the default branch, a push
  to it and a forced push; and a commit, a merge or a push that skips the plugin's git hooks, by `--no-verify`, by a
  commit's `-n`, or by another folder of hooks that `core.hooksPath` sets among git's own options, and one in a line
  that names a `GIT_CONFIG_` variable anywhere; and a line of `git config` that sets `core.hooksPath`. It refuses as well a line that would write the person's word in their place: one that starts another session
  of `claude`, whose message would be taken for theirs, one that names the files where the plugin keeps their word,
  one that names the reports, the log or the text of a pull request beside them and holds `..` in a path or, outside
  single quotes, a sign by which the shell makes a path other than it is written (`$`, a backtick, a brace, `*`, `?`
  or `[`), which can climb to those files, since a line that reads a report writes its path plainly, and one that
  runs the hook of their message by hand. It reads the command as text, so it too stops a mistake and is no boundary;
  it refuses a line of bash that holds `case` or `esac` inside `$( )`, where it cannot tell where the `$( )` ends. Of
  the profile, this guard and the edit gate read the default branch alone: a profile that another key makes invalid
  does not switch them off. Where the platform gives this guard, the edit gate, or the hook that starts an agent, an
  input that is no JSON object, it refuses the call in a project that has joined, and in a worktree without a profile
  of its repository, since it cannot judge it, and has the session tell the person. This guard and the pre-push one stand also on the branch that a remote names as its
  default, where git knows it, as it does in a clone: a profile that names another branch does not open that one. In a
  worktree of a branch without a profile, this guard stands on the profile of the repository's main folder, since the
  worktree shares its branches, remotes and git's own folder, and judges by the worktree's own branch.
- **The pre-push guard.** A git hook that refuses a push to the default branch, once the remote has it, and a push that
  is not a fast-forward. Git does not clone hooks, so every session's start places it again where it is missing or old.
  It stops a mistake, and `--no-verify` gets past it: where the host protects branches, that is the control. Of a
  project on GitHub, github.com or an Enterprise server, `honsha doctor` asks `gh` whether the default branch is
  protected there. It also asks whether GitHub warns of vulnerable dependencies: a vulnerability that is found in a
  dependency the project holds already comes with time, and no work brings it in, so between two assessments only the
  host tells of it. Only an administrator of the repository reads that setting, and GitHub answers "not found" to
  anyone else as it does where the alerts are off: where `gh`'s user is none, the doctor says that it cannot tell. Of
  another host the plugin can ask neither, and says that both are the person's to see to. On any
  host it says whether a pipeline that the repository holds runs the project's checks: a workflow of GitHub or Gitea,
  `.gitlab-ci.yml`, `azure-pipelines.yml`, `bitbucket-pipelines.yml`, a `Jenkinsfile` and the like.
- **The commit check.** A second git hook, placed with the first, refuses a commit whose first line is not in the form
  of Conventional Commits: `<type>(<scope>): <subject>`, the scope where it helps, the subject with a lower-case
  start and no full stop. What git writes by itself passes: a merge, a revert, the commits that a rebase folds. It is
  refused as the commit is made, when the message costs nothing to write again; it too stops a mistake, and
  `--no-verify` gets past it.
- **The secret check.** A third git hook has gitleaks read what a commit would add, and refuses the commit where it
  finds a secret, before the secret is in the history: taking it out of there afterwards means a new secret and a
  history written again. It prints the file and the line, never the value. A `gitleaks:allow` comment on the line is
  not heard, here and in the scans: a value that is no secret is silenced in `.gitleaksignore`, which the security
  reviewer always reads. Where gitleaks is not installed, or does
  not run to its end, the commit goes on: a tool that is missing or broken keeps no commit from being made, and
  `honsha doctor` says how to install it. It too stops a mistake, and `--no-verify` gets past it.
- **A repository's own git hooks.** Where a repository has a hook of its own in any of the three places, the plugin
  touches nothing: `honsha init` says so and has the session ask the person, who chooses. `honsha init --hooks replace`
  puts the plugin's hook in its place, and theirs is gone. `honsha init --hooks integrate` keeps theirs beside the
  plugin's, as `pre-push.own` for instance, and the plugin's hook runs it after itself, with what git gave, where it
  lets the push or the commit through. Where a repository keeps its hooks elsewhere (`core.hooksPath`), the plugin
  touches nothing and `honsha doctor` says so.
- **Without a profile.** The three hooks are files in the repository's `.git/hooks`, which every branch shares. Where
  there is no `honsha.json`, in the folder or in the last commit, they refuse nothing: on a branch from before the
  project joined, and in a project that took its profile away. Deleting the three files removes them.

## Commands

| Command                                   | What it does                                                                      |
| ----------------------------------------- | --------------------------------------------------------------------------------- |
| `honsha init [folder]`                    | Makes a repository join: profile, `docs/project/`, git hooks. Safe to run again.  |
| `honsha init --hooks replace\|integrate`  | On the person's word: what becomes of a git hook of the repository's own.         |
| `honsha work new <slug> --lane <lane>`    | Opens a work from the default branch, and clears what merged works left.          |
| `honsha verify`                           | Runs the profile's `verify` commands, in `sh` on every system. One line per pass. |
| `honsha review`                           | Runs the checks, builds the round's pack and names the reviewers to start.        |
| `honsha review record`                    | Records the answers kept as the reviewers ended, and says what comes next.        |
| `honsha work lane <lane>`                 | Has the current work take a larger lane. A lane is never made smaller.            |
| `honsha work update`                      | Merges the default branch into the work, mending the conflicts of lessons.        |
| `honsha work check`                       | Says what the current work lacks before it can be closed. Changes nothing.        |
| `honsha work close`                       | On the person's word: records review and verification, commits, pushes.           |
| `honsha work reopen`                      | Opens a closed work again, for what the person asks before they merge.            |
| `honsha work clear`                       | Clears what merged works left: their branches, origin's refs, their worktrees.    |
| `honsha relay`                            | Prints the line by which another session takes the person's latest message here.  |
| `honsha lesson add <store> <topic>`       | Writes a lesson, from stdin, in the store `project`, `machine` or `hub`.          |
| `honsha lesson find [word…]`              | Prints the lessons that hold any of the words, closest first; alone, the topics.  |
| `honsha topics [card]`                    | Prints when to consider what, or one card: `code` or `security`.                  |
| `honsha assess [security] [quality]`      | Opens the work of an assessment, runs the scans and builds the assessors' packs.  |
| `honsha assess record`                    | Writes the reports from the answers kept as the assessors ended, and commits.     |
| `honsha levels`                           | Says which model and effort each level of the plugin's agents is on the machine.  |
| `honsha levels set <level> <part> <name>` | On the person's word: gives a level a `model` or an `effort`, on this machine.    |
| `honsha levels unset <level> <part>`      | On the person's word: has a level leave its `model` or its `effort` unsaid again. |
| `honsha hub [folder]`                     | Says where the machine's hub is; with a folder, on the person's word, names it.   |
| `honsha doctor`                           | Says which tools are on the machine, what the project lacks, and how to install.  |

A work can be closed when its file is complete, no document of `docs/project/` is still its template, nothing is
uncommitted, the last round of its review passed on the change as it stands, no secret is found in its commits, and
`verify` passes. `honsha work check` runs the scans, `verify` and the coverage, and the close takes what they verified
on the commit that the person answered on: it runs them only where none ran there, as after the record of an
assessment. Closing pushes the branch where the
profile names a host, and prints how the change is proposed there; it opens no pull request by itself yet. The pull
request's text is a file that each close writes again in the plugin's folder inside git's own: the path of the work's
file and its outcome, the part that the person approves. On GitHub the close prints `gh pr create` with that file,
and `gh pr edit` for a branch whose pull request is open already, as after a reopen.

A repository joins when the person asks a session for it (the skill `honsha:join`): until then the plugin does
nothing there. It joins in its first work: `honsha init` writes the profile and the documents, and they are the change
of a work of the quick lane, in which the session sets the profile with the person's answers and fills the documents
in. Once the person has merged it, the session assesses the project's security and the quality of its code, unless
they say no: the close of a work says that this comes next for as long as the project was never assessed.

Where the profile names a host, `honsha work new` first brings the default branch to where the host has it, so that a
work starts from what the person last merged there. `honsha review`, `honsha work check` and `honsha work close` read
a work's change from where its branch leaves the default branch, or leaves `origin`'s where the last fetch left that
ahead of the local one, so that what the work brought in from the host is not read as its own: they fetch nothing, and
say which they read; where the two have parted they read the local one, and say to tell the person.

`honsha work update` brings the default branch into the current work when it moved under it, as when the person
merged another work first: origin's, fetched first, where the profile names a host, and the local one where it names
none. It merges, never rebases, since the work's branch may be pushed, and pushes nothing. Where both sides added
lessons to one topic, the project's or, in the hub's repository, the hub's, it keeps the lessons of both; where the
topic would then hold more than ten, or one symptom twice, it writes them and leaves the file a conflict, with the
reason. It stops at any other conflict, names each file and leaves the merge in progress, to be resolved and committed
or given up. It changes nothing on a closed work, which `honsha work reopen` opens first, nor over changes that are not
committed, nor where origin does not answer. The work's base has moved after it: its review runs again.

`honsha work clear` clears what merged works left on the machine: a merged work's worktree, its branch, and origin's
ref of it. A work is merged where the default branch, first brought to where the host has it, holds the work's file
and the whole of its branch; one whose file it holds and whose commits it lacks, as after a squash, is named and left.
A work's worktree is the one that has its branch taken out, or, where none has, the one on no branch at the branch's
tip, as archiving the work's session leaves it. Where two worktrees stand there, or the default branch does too, as
after a fast-forward merge, which is the work's is not known: each is named and left, and so is the branch. A worktree
on no branch at any other commit is not touched. A worktree goes only where git would remove it without `--force`, and
never the folder that runs the command or one that holds it, and the branch goes only after it: the command is run
from another folder once the session that worked in the worktree is archived, as by the session that started it when
it hears of the merge. The folder is removed by Node.js, which follows no link, and git then forgets the worktree: Git
for Windows's own removal follows a junction out of the worktree, as pnpm makes them in `node_modules`, and deletes
what it finds there. `honsha work new` deletes the branch that it starts from, where that held nothing of its own and
follows no other, as a new worktree's does, then clears as `honsha work clear` does. Each prints a line for what it
cleared and for what it left, with the reason.

A work that carries out an entry of the hub's backlog is opened with `--backlog <number>`: its file then holds
`- Backlog: <number>` under its branch, the work's trace of the entry, since the hub reads no work. The plugin writes
the number it is given, in four digits or more, and reads nothing of the hub for it. What a work leaves over stays in
its file, and becomes an entry of the hub's backlog only where an ordinary use meets it or the person asks for it.

## The profile

`honsha.json`, at the repository's root. Every key is optional, and a key that the plugin does not know is refused.

| Key                       | Default  | What                                                                                                  |
| ------------------------- | -------- | ----------------------------------------------------------------------------------------------------- |
| `language`                | `"en"`   | the language of the project's documents                                                               |
| `defaultBranch`           | `"main"` | the branch that only the person moves                                                                 |
| `provider`                | `"none"` | `"github"`, `"other"` or `"none"`: where the repository is hosted                                     |
| `verify`                  | `[]`     | the commands that check the project, in order                                                         |
| `sensitivePaths`          | `[]`     | the files and folders that the security reviewer always reads: paths from the root, no patterns       |
| `securityAssessmentDays`  | `30`     | how many days an assessment of the project's security is current                                      |
| `qualityAssessmentDays`   | `90`     | how many days an assessment of the code's quality is current                                          |
| `public`                  | `false`  | whether anyone can read the repository: what the security reviewer and assessor find is not committed |
| `coverageReport`          | `""`     | the coverage report, in LCOV, that a command of `verify` writes                                       |
| `coverageMinimum`         | `90`     | how many in a hundred of a work's added lines the tests must run                                      |
| `acceptedVulnerabilities` | `[]`     | the vulnerable dependencies that the person took: `id`, `package`, and their words in `accepted`      |

`honsha init` reads `provider` from the address of `origin`: github.com, a server whose name has `github` as one of its
parts (`github.example.com`), and `ghe.com` are GitHub, and any other host is `"other"`. A GitHub Enterprise server under another name is the person's
to set to `"github"`.

The commands of `verify` run in `sh` on every system, so that a command written once holds alike on each machine
and is read as a session's own shell reads it. Windows has no `sh` of its own: there it is the one that comes with
Git for Windows, and `verify` says so where it finds none. On Windows that `sh` takes an argument that begins with
`/` for a path and rewrites it, and finds the tools that come with git, `find` and `sort` among them, before the
system's. It is `sh` and not bash: what bash alone reads, `[[ ]]` for instance, passes where `sh` is bash and fails
where it is not.

## Install it

It needs Node.js 26 or later and git. On an older Node.js the plugin cannot run and says so: `honsha` names the
version that it needs, and in a repository that has joined the session is told at its start, and its edits are refused
until a newer one is there. Elsewhere it stays silent.

This repository is also the marketplace that holds the plugin. In a session of Claude Code:

```
/plugin marketplace add twoends-org/honsha
/plugin install honsha@honsha
/reload-plugins
```

From a shell it is `claude plugin marketplace add twoends-org/honsha` and `claude plugin install honsha@honsha`,
and a new session loads it. It is installed for the person, in every project of the machine, and does nothing in a
repository that has not joined. `claude plugin update honsha@honsha` takes a newer version: by default nothing updates
it by itself. `claude plugin uninstall honsha@honsha` removes it; the three git hooks that it placed in a repository
stay, and act while that repository holds its `honsha.json`, until their files are deleted.

To try it from a checkout, for one session and without installing it:

```
claude --plugin-dir <this folder>
```

The manifest names no version, so each commit is one. `honsha doctor` says first which commit of the plugin runs, and
from which folder: Claude Code names the folder of the copy that it installs by the commit's first hex digits, as
`~/.claude/plugins/cache/<marketplace>/<plugin>/<12 hex digits>`, and a checkout that holds its own `.git` is asked
of its git, which also says whether it holds changes not committed.

`honsha` is a command of the session: Claude Code puts the plugin's `bin` folder on the path of the shell of its Bash
tool, and that is where the commands of this file are run. A command that this file calls the person's is one that
the session runs when they ask for it.

## Work on it

The scripts are TypeScript that Node.js runs directly: the plugin needs no package to run. The packages of
`package.json` only check the scripts, and nobody who uses the plugin installs them.

```
node --test
pnpm install --frozen-lockfile
pnpm check
pnpm format
```

`pnpm check` runs four checks and stops at the first that fails: the types (`tsc`), the lint (`oxlint`), what is
exported or installed and never used (`knip`), and the format (`prettier`). `pnpm format` rewrites the files in that
format. On GitHub a workflow (`.github/workflows/check.yml`) runs the tests and `pnpm check` on Linux, for every
pull request and every change of `main`.

The tests say what the scripts do; `evals/` holds what a session does with the plugin, which only a model can show.
Each case builds a small repository, gives a session one request and judges where it stops: at the lane, at the
plan's approval, at a merge that is the person's, and that the plugin stays silent where a repository has not joined.

```
pnpm evals
pnpm evals --runs 1 --ablation none
```

`pnpm evals` runs `claude plugin eval` on the plugin, with the cases' own `fixture.sh` and with no report published,
and passes on what it is given. A fixture is a bash script, so on Windows the bash that comes with Git is put first
on the path. The cases run on a copy of the plugin without what git ignores (`.evals-plugin/`, removed as the run
ends), so that a case starts from the plugin's own files and from short paths. Each run has a temporary folder of its
own, where the cases' sandboxes go, so that runs from two worktrees at once leave each other's alone. It cleans up
after itself: only the last run's report stays in `evals/results/`, and the run's temporary folder is removed as the
run ends, with what failed cases left there (`--keep-temp` keeps it, and the run says where). The cases stop before a
shell command: an eval runs the shell in a sandbox, which not every system has.

Every run is a call to a model, so the evals cost money, their outcome can differ from one run to the next, and they
are no part of `pnpm check`. Whoever changes the plugin runs them, by hand, in two cases:

- **After a change of what a session reads**: a skill, an agent, the start context, the first principles, or what a
  hook or a command tells the session to do next. The second line above is enough, one run for each case with the
  plugin: run it before the change is called done. A change of the scripts that touches none of those texts needs the
  tests and `pnpm check` alone.
- **Before a version is published**: the first line, three runs for each case and as many again without the plugin,
  which shows what the plugin changes in a session.
