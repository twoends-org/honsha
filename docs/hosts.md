# A module for another host

A **host** is the place where a repository is kept and its changes are merged. The plugin works on any of them; what is
particular to one is a module, as `modules/github/`. This page says how to make another: for Bitbucket, Azure DevOps,
GitLab, a server of your own.

## What works without it

With `"provider": "other"` a session makes, reviews and pushes a change as anywhere. Without a module, three things are
the person's:

- they open the pull request themselves, with the text that the plugin prepared, and tell the session when they merged it;
- they see to the host's settings: how a pull request is merged, the protection of the default branch, the warnings of
  vulnerable dependencies;
- they say in the profile whether anyone can read the repository (`public`), and have that merged. Until then what a
  review finds of the security is not committed, and a session waits for their yes before it pushes a work in the cases
  that hold where anyone can read it, as `honsha work check` says them.

Nor is a command of the host's own program refused to a session there: the plugin holds the program of a host whose module is
on, and looks at no other. Where it cannot tell which host the profile names, as where `provider` is written wrong, it holds the
program of each that it knows until that is put right, and a change that names another host is held to the one before until
it is merged.

## What it gives

A folder `modules/<name>/`, whose name is what the profile writes as `provider`. Nothing else in the plugin names it.

| File          | Holds                                                                                            |
| ------------- | ------------------------------------------------------------------------------------------------ |
| `module.ts`   | The declaration, with a `host` (`Host` in `base/module.ts`). It loads the rest when it is called |
| `<name>.ts`   | The questions to the host, the steps to propose a change                                         |
| `commands.ts` | Which commands of the host's program a session may run, where the module uses one                |
| `tools.ts`    | The host's command-line program, where the module uses one: how it is found and installed        |
| `testing.ts`  | `EXAMPLES`, what the common tests try it with (`HostExamples` in `base/host-testing.ts`)         |

| Of `host`  | What it is                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `label`    | The host's name, as a person writes it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `scan`     | What it calls its scan of the code. Where it has none, `a scan of the code`: the line that says so names it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `warnings` | What it calls its warnings of vulnerable dependencies                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `holds`    | Whether a remote's address is of this host. A repository that joins takes its `provider` from it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `asked`    | What is asked on one repository: who can read it, each setting, read and put right (`Settings`), the vulnerabilities that the host warns of today (`Warning`), the open alerts of its scan of the code (`CodeAlert`), how one of its checks stands on a commit (`check`), how the last pull request of a branch stands (`pullRequest`), and which checks of a commit failed (`failedChecks`)                                                                                                                                                                                                                                                                |
| `propose`  | The lines that open the pull request on the repository of `origin`, and that give an open one another text                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `program`  | The host's own program, where the module uses one, with what a session may run of it (`HostProgram`): its `name`; `refuses`, why a command is not a session's to run, and nothing for one that is on the module's list, which holds what reads and what opens and works on a change, or `follows` for one that waits for what happens on the host, whose refusal names `honsha work wait`; `runs`, what the list holds, in one line for a session that was refused. Every command that is not on the list is refused, one that the module does not know too, and the plugin itself refuses each that `xargs` starts, whose words the line does not all show |

## How to make one

1. Copy `modules/github/`, and rename what is GitHub's.
2. Write `EXAMPLES` first: the addresses, the lines of the program that a session may run, and those that are refused, by
   what they do. A module that starts a program, or names one among its tools, and gives no list for it does not pass the tests. The program's own commands that merge, approve, change the settings, or act as another account or with
   other rights have each their list. Of all the rest, try what changes something, as a direct call to the host's
   interface, what may stand for another command, as an alias, and what the line does not say. Let a direct call through
   only where the line shows that it reads. Run `node --test dev/hosts.test.ts`, and go on until it passes.
3. Ask within the limit of `asker` (`base/host.ts`), which stops a program that does not answer. A command asks nothing twice
   (`modules/github/questions.ts`), and what waits for no other answer goes together, by `together`: two at once and no more,
   since a host counts what goes on at the same time for all that an account runs. Where the host refuses for a limit of its
   requests, `Limits` tells `asker`, which asks nothing more, and holds the next command of the same process to it until the
   moment that the host gave (`modules/github/limits.ts`). A question that has no
   answer gives `{ unknown: "<why>" }` and stops nothing: `unknownBy` takes the reason from what the program wrote as its
   error, shown as data, and never from what it printed, which others may have written: of an answer in a form that the
   module does not read it says that alone. To tell one error from another, read `errorOf`, which is not cut. In a reason
   of your own, as the `why` of an answer that the program was not asked for, what others wrote goes through `asData`
   (`base/text.ts`). Where a variable of the environment has the program write there what it asks and is answered, start
   it with that turned off. Ask of the repository of `origin`, whatever the program
   would choose by itself. `spawner` starts a program with no shell, and Windows starts no `.cmd` that way: a program that
   is one there, as many written in Python or Node.js are, is started by its interpreter, with its script as the first
   argument.
4. A setting is read as `yes` by a stricter rule too, and its `write` loosens nothing that is there. What the host does not
   have, or does not offer to a repository by its plan, gives `{ refused: "<why>" }`: the plan is known by the host's
   answer, and never by a list. The words of each setting are the plugin's, the same for every host (`modules/setup/host-settings.ts`).
   A rule of the default branch says too whom the host lets pass it (`passing`), in words made here and not in the
   host's. What the host keeps from the account that asks has `shownTo` beside its `unknown`: `"administrators"` where it shows
   it to whoever administers the repository, and the sessions then tell what the person's run saw, or ask for one;
   `"others"` where only another account may see it, and they tell what a run saw, but ask for none; `"nobody"` where the
   host does not answer it at all, and no run is told or asked for. A host that failed has none.
5. `vulnerabilities` gives what the host warns of in the dependencies, on the default branch: all of it, and not what the
   person dismissed there. Where the warnings are off, a page did not come, or the host has none, it says why it is not known,
   and never an empty list; where the host's own answer says that it stays so until somebody changes something, as where
   the warnings are off or the sign-in lacks a right, `stands: true` goes beside its `unknown`. Name each as a public
   database does: where one has no such name, the whole is not known. The review of the upkeep puts them beside what the
   scan of the folder found, and its session may write them where anyone reads. `codeAlerts` gives by the same rules what the host's own scan found in the
   code, and says why it is not known where that scan never read the default branch too: an open one is told in the session alone.
   Where none is open, its last reading that ended well counts for the commit that the default branch stands on, and for
   any other for 7 days: after them it is not known, with `stands: true`, and the reason gives the day of that reading.
   Where the scan reads each language by itself, one that stayed behind the others by more than 7 days, and on another
   commit, makes it not known too, and the reason names the first ten of these and counts the others, also beside a scan
   that stopped as a whole and a question on the branch that had no answer. One that was not read for 30 days, while the
   others were, counts as taken out. The last thousand readings are looked at and no more: one that they do not hold counts so
   too, and where there are a thousand and they go back 7 days at most it is not known; fewer are all that there are.
   `stands: true` goes with each of these too. A host with no such scan answers `refused`. Where the host
   sells that scan for a repository that not everybody reads, and itself answers that this is one and that the scan is not
   on, it gives `{ off: "private" }`: nobody is told to turn it on.
6. `check` says how the host's check of that name stands on one commit: `none` where none began, `failed` where any run
   of it ended otherwise than well, whichever is the last, and `passed` only where each ended well. A run that someone
   may begin who has no right to write in the repository, as by a pull request with the same commit, counts for nothing
   wherever the host tells it apart. One that was cancelled counts only where there is no other, and one that was
   skipped never: it proved nothing. A commit that the host does not hold is not known, and neither is a check of which
   it gives a part of the runs. `honsha publish` waits by it where the profile names such checks (`publishChecks`), and
   the setting `checks` is that rule.
7. `pullRequest` gives the last one that was opened from a branch into another, also once the branch is gone there:
   `merged` only where it was merged, `closed` where it ended without that, and `none` only where the host said that there
   is none. See that the answer is of those two branches, and that the first is in this repository and not in a copy. `failedChecks` gives the names of the checks that failed on a
   commit, once none of them runs any more: `running` until then. One that somebody stopped, or that waits for a person, did
   not fail, and one that a copy of the repository began counts for nothing. Both are asked every minute, and later every
   five, for as long as a change waits for its merge: each is to cost the host little.
8. Name no secret and ask for none: the program has its own sign-in, which the person makes.
9. Add a test of your own for how you read the host's answers and what you write, as `modules/github/settings.test.ts`.
10. Add the module to the table of modules in `README.md`, and to the steps of the map where it acts (`site/path.json`). Run
    `node --test` and `pnpm check`.

The tests start no request: they prove that the module keeps the contract, and not that the host answers as you expect.
Try `honsha host` and, by the person's hand, `honsha host apply` in a repository of that host before you rely on it.

A module that uses no program leaves out `program`. Then nothing sees a merge, or a change of the settings, that a session
makes there by another way, and the host's protection of the default branch is the one control.
