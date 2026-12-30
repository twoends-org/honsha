# Honsha

**A plugin for Claude Code that gives every repository the same careful way of working.** You ask for a change in your
own words. A session of Claude plans it with you, writes it and tests it. Other agents, that never saw your
conversation, review it until they find no real problem. Then you merge it.

Without it, how carefully a change is made depends on what you remember to ask for each time. With it, every change but
the smallest gets a plan, tests and a review, and what a command can check, a command checks.

**[See it on one page](https://twoends-org.github.io/honsha/)**: the path of a change, and what each module does at each step.

**There are two plugins.** Begin with the first; add the second when you have several projects to follow.

| Plugin                                                                  | For                                | What it does                                                                                                                            |
| ----------------------------------------------------------------------- | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| **`honsha`**, this one                                                  | Each repository                    | Takes care of every change, from your request to the merge                                                                              |
| **[`honsha-hub`](https://github.com/twoends-org/honsha-hub)**, optional | Whoever keeps several repositories | Follows them all from one place: what there is to do and where, how each one stands, the configurations and the lessons that they share |

## How a change goes

```mermaid
flowchart LR
    R([You ask]) --> P{{"You approve<br/>the plan"}}
    P --> C[Code<br/>and tests]
    C --> V[Review]
    V -- something is wrong --> C
    V -- all is well --> PR[Pull request]
    PR --> M{{"You merge"}}
    classDef stop fill:#fde68a,stroke:#b45309,color:#000;
    class P,M stop;
```

The two yellow steps are yours. Only a change of a few obvious lines skips the plan and the review.

## Start

You need [Claude Code](https://claude.com/claude-code) **2.1.292 or later**, as `claude --version` says, **Node.js 26 or
later** and **git 2.41 or later**. Three more programs are worth having: `gitleaks` looks for secrets, `osv-scanner` for
known vulnerabilities, and `gh` opens the pull requests on GitHub. Without one of them that step is skipped, or left to
you.

**1. Install the plugin.** In a session of Claude Code:

```
/plugin marketplace add twoends-org/honsha
/plugin install honsha@honsha
/reload-plugins
```

With several projects, you can add the hub now or later: [its page](https://github.com/twoends-org/honsha-hub) says how.

**2. Have a repository join.** Open a session in the repository and type `/honsha:join`. The session looks at the
project, asks you what it cannot see for itself, and prepares a change. **Merge it, and the repository has joined.** The
change adds `honsha.json`, which holds the project's settings, and four short documents in `docs/project/`. Git hooks
are placed in your own clone: from then on they refuse a push to the default branch, yours too, since each change goes
through a branch that you merge, and a commit whose message is not in the form of [Conventional
Commits](https://www.conventionalcommits.org).

**3. See what is missing.** Ask the session to run `honsha doctor`: it says what is missing on your computer, in the
project and on GitHub, and how to put it right. It proposes too what a project is best like, by [the
standard](docs/standard.md), and asks for none of it: what does not serve yours you give up, with the reason, and it is
proposed no more.

**4. Ask for something**, as you always do: _"add a filter by date to the list of orders"_. The session follows the
plugin by itself.

The plugin does nothing in a repository that has not joined. The commands written here as `honsha …` work inside a
session: you ask for them, and the session runs them.

## What happens when you ask

1. **The session chooses a lane**, which is how much care the change needs, and tells you which.
2. **It writes a plan and waits for your yes.** No code is written before.
3. **It writes the change and its tests**, on a branch of its own.
4. **The reviewers read it.** They start from a fresh context, with what you asked and the change, and cannot modify
   anything. What is wrong is corrected and read again, until a round finds nothing wrong. Where three in a row fail, the session
   stops and asks you: make the change smaller, go on, or give it up. Small things that stay open, the
   session tells you. The project's tests run meanwhile, and a round passes only where they pass too. They are stopped
   where the reviewers find something to correct, and run again on what is corrected.
5. **The last checks run**: the search for secrets and for known vulnerabilities, and the project's tests where something
   changed since they passed.
6. **The branch is pushed to GitHub, or to the host that you use, and a pull request is opened.** The session asks you
   first only where the change holds or answers what others wrote; and, in a repository that anyone can read or of which the
   plugin cannot tell, where the push would show a hole that others could use against your project or those who run its
   default branch, what a review found of the security, or a commit that nothing read for secrets. Where the text of the
   work changed since you approved its plan, it shows you what changed with the pull request.
7. **You merge**, or ask for something more. On GitHub the session sees by itself that you did, and clears what the change
   left behind. Tell it yourself where you merge more than a day after the pull request was opened, or closed Claude Code or
   turned the machine off meanwhile. Where a check of the pull request fails, it corrects the change without asking, as
   long as it stays inside the plan that you approved, has it reviewed again, and tells you what failed and what changed.

| Lane       | For                                                                                                                 | Plan        | Review                                                     |
| ---------- | ------------------------------------------------------------------------------------------------------------------- | ----------- | ---------------------------------------------------------- |
| `quick`    | One obvious change of a few lines                                                                                   | none        | none, and it cannot touch a file that matters for security |
| `standard` | One thing, in a few files                                                                                           | a few lines | yes, with a second reader for security where it matters    |
| `planned`  | All the rest: a new dependency, a change of the data, permissions, a public interface, more than one reasonable way | in full     | yes, always with a second reader for security              |

A change can move to a larger lane while it is made, never to a smaller one. A request too large for one change is
divided into several, that you merge one at a time.

## What stays yours

- **The plan and the merge.** From the start, a session is told never to merge into the default branch, push to it, or
  rewrite what was pushed, and is stopped if it tries: the [modules](#the-modules) `flow` and `guards` do this. On GitHub,
  `github` does the same for the merge of a pull request, its approval, GitHub's settings and the session's own sign-in
  there.
- **What the host protects.** The plugin stops mistakes, and is no lock. What really protects your default branch is the
  rule that you set on GitHub, or on the host that you use. On GitHub, `honsha host` says what differs from what the
  plugin wants there, and gives you the line that puts it right: you run it, and a session is refused it.
- **The decisions that nobody can take for you**, as whether to live with a vulnerability that has no correction yet.
  The session brings you each one, with what it recommends.

## Questions

**What does it cost?** Time and tokens: each round of a review starts one or two agents that read the change. In return,
less of what you merge comes back to be corrected. A project can go without the review, or choose which model does it.

**What changes for a colleague who does not have the plugin?** Little. The plugin and its git hooks are only on the
machines of those who installed it. Two cases differ: a project that keeps its git hooks in a folder of the repository has
the plugin's there too, and they run for everyone; and what you put right with `honsha host apply` is on GitHub, which holds
everyone to it.

**What do I install?** The last commit of `main`, which takes only what this repository's pipeline passed and whoever
maintains the plugin merged. The agents reviewed it first, but for a change of a few lines that touches nothing sensitive.

**How do I know that there is a newer version?** The session tells you when it starts: once a day the plugin asks its own
repository on GitHub. You take it with `claude plugin update honsha@honsha`, in a terminal, and the sessions that you start
after that use it. To have Claude Code do it by itself, type `/plugin`, open **Marketplaces**, choose `honsha` and turn
auto-update on: for this marketplace it is off by default.

**Can a newer version change my project?** Not by itself. Where it writes its files in a new form, the change that takes
your project there waits for you like any other. Once you merge it, everyone who uses the plugin on that project needs the
newer version.

**How does a project leave?** Delete its `honsha.json` yourself, commit that with a message as `chore: leave honsha`,
and merge it. The plugin and its git hooks then do nothing there. What `honsha host apply` set on GitHub stays, until you
change it in the repository's settings: the ruleset `honsha` is there under the rules.

**How do I remove the plugin?** `claude plugin uninstall honsha@honsha`. Its git hooks stay in your clones, and go on
refusing a push to the default branch where there is a `honsha.json`. `git rev-parse --git-path hooks` says in which
folder they are: delete those that say `honsha:` in their second line. If you chose to keep a hook of your own, it is
beside it, as `pre-push.own`: give it back its name.

## When something stops

Every refusal says why and what to do next, and nearly always the session does it. These few are for you:

| What stops                                                        | What you do                                                                                     |
| ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Node.js is older than 26, and every edit is refused               | Install a newer one, and check that `node --version` says so in that folder.                    |
| `honsha.json` holds a setting that the plugin does not know       | Correct the setting, or update the plugin.                                                      |
| A secret is in the commits of a change                            | Cancel it where it was made, and take it out of the commits yourself: a session does not do it. |
| Anyone can read the repository, and `honsha.json` does not say so | Write `"public": true` there.                                                                   |
| A change brings in a vulnerability that has no correction         | Tell the session that you accept it, and why, or give the package up.                           |

## The modules

The plugin is made of modules, and each project keeps the ones that it wants. To go without one, name it in
`honsha.json`, as `"modulesOff": ["upkeep"]`: it goes off once that change is merged.

| Module         | What it does                                                                                                                                                                                                                    | Without it                                                           |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `setup`        | Has a repository join, and says what is missing or wrong                                                                                                                                                                        | It is always on                                                      |
| `flow`         | Leads a change from your request to the merge: the lanes, the plan, a branch for each change, the wait for your merge                                                                                                           | There are no lanes, and no plan to approve                           |
| `review`       | Has the change read by agents that did not write it, until none finds a real problem                                                                                                                                            | Nobody reads a change but you                                        |
| `security`     | Looks for secrets and known vulnerabilities, and has a second agent read what is sensitive                                                                                                                                      | Nothing looks for them                                               |
| `quality`      | Runs the project's checks and, if you ask for it, has the tests cover a minimum of the new lines                                                                                                                                | A change ends without a check                                        |
| `dependencies` | Says how a package is added, updated or removed, and what that brings with it                                                                                                                                                   | A session adds packages as it sees fit                               |
| `guards`       | Refuses a session what of git is yours: the merge into the default branch, the push to it, a rewritten history, a skipped hook, your word on which branch that is                                                               | Nothing here stops any of it: only what the host itself refuses      |
| `lessons`      | Writes down what a mistake taught, and finds it again before the next change                                                                                                                                                    | The same mistake can come back                                       |
| `upkeep`       | Tells you when it is time to look at the whole project for what is old, duplicated or left open                                                                                                                                 | Nothing says that it is time                                         |
| `github`       | Says how to open the pull request, whether you merged it, and who can read the repository, puts GitHub's settings right, and refuses a session every command of `gh` but those to read and to propose, and these too by `xargs` | You open it, and look yourself. Nothing here stops a command of `gh` |

`github` is turned on when a repository that is on GitHub joins. For one that goes there later, write `"provider":
"github"` in `honsha.json`. **On another host**, as Bitbucket or Azure DevOps, a session plans, reviews and pushes in
the same way, and three things are yours: to open the pull request, to see that the host protects the default branch and
warns of vulnerable packages, and to write in `honsha.json` whether the repository is `public`. Nor does the plugin look at
the host's own command-line program there: what a session runs of it is between you, Claude Code and the host.
[docs/hosts.md](docs/hosts.md) says how to add a module for a host.

## The skills

A skill is what a session follows to do one kind of thing. The first two start by themselves. The others start when you
ask in words, or type their name after a slash, as `/honsha:upkeep`.

| Skill                 | When it starts                                                                              | What it does                                                                                                                                    |
| --------------------- | ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `honsha:work`         | Before any change                                                                           | Carries the change out, from the plan to the pull request                                                                                       |
| `honsha:dependencies` | When a change touches the packages                                                          | Changes the versions that the plan names, and no other                                                                                          |
| `honsha:join`         | When you ask, in a repository that has not joined                                           | Sets the plugin up there                                                                                                                        |
| `honsha:assessment`   | When you ask. The first one is offered after your first merge, and starts unless you say no | Reads the whole project for security or quality, and writes a report. It corrects nothing                                                       |
| `honsha:upkeep`       | When you ask                                                                                | Looks for what is old, duplicated or left open, and proposes three corrections at most, each of which stops at its third failed round of review |

[docs/reference.md](docs/reference.md) lists every command, every setting of `honsha.json` and the agents.

## Work on the plugin

[.claude/rules/plugin.md](.claude/rules/plugin.md) says how the plugin itself is changed, with what is of this one alone in
[CLAUDE.md](CLAUDE.md), and [docs/project/](docs/project/) how it is made. To report a vulnerability, follow
[SECURITY.md](SECURITY.md). The licence is [MIT](LICENSE).
