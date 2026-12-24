# A module for another host

A **host** is the place where a repository is kept and its changes are merged. The plugin works on any of them; what is
particular to one is a module, as `modules/github/`. This page says how to make another: for Bitbucket, Azure DevOps,
GitLab, a server of your own.

## What works without it

With `"provider": "other"` a session makes, reviews and pushes a change as anywhere. Without a module, three things are
the person's:

- they open the pull request themselves, with the text that the plugin prepared;
- they see that the host protects the default branch and warns of vulnerable dependencies;
- they say in the profile whether anyone can read the repository (`public`). While nobody says it, what a review finds of
  the security is not committed, and a session waits for their yes before it pushes the branch of a work.

## What it gives

A folder `modules/<name>/`, whose name is what the profile writes as `provider`. Nothing else in the plugin names it.

| File         | Holds                                                                                            |
| ------------ | ------------------------------------------------------------------------------------------------ |
| `module.ts`  | The declaration, with a `host` (`Host` in `base/module.ts`). It loads the rest when it is called |
| `<name>.ts`  | The questions to the host, the steps to propose a change, the commands to refuse                 |
| `tools.ts`   | The host's command-line program, where it has one: how it is found and installed                 |
| `testing.ts` | `EXAMPLES`, what the common tests try it with (`HostExamples` in `base/host-testing.ts`)         |

| Of `host`  | What it is                                                                                                 |
| ---------- | ---------------------------------------------------------------------------------------------------------- |
| `label`    | The host's name, as a person writes it                                                                     |
| `warnings` | What it calls its warnings of vulnerable dependencies                                                      |
| `holds`    | Whether a remote's address is of this host. A repository that joins takes its `provider` from it           |
| `asked`    | The questions on one repository: who can read it, whether a branch is protected, whether the host warns    |
| `propose`  | The lines that tell a session how to open the pull request, and how to give an open one another text       |
| `program`  | The host's own program, where it has one. The guards read each command of it                               |
| `refuses`  | Whether a command of that program merges or approves: both are the person's, whichever way the program has |

## How to make one

1. Copy `modules/github/`, and rename what is GitHub's.
2. Write `EXAMPLES` first: the addresses, and every way in which the program merges or approves, its direct calls to the
   host's interface among them. Run `node --test dev/hosts.test.ts`, and go on until it passes.
3. Ask within the limit of `asker` (`base/host.ts`), which stops a program that does not answer. A question that has no
   answer gives `{ unknown: "<why>" }` and stops nothing. One that the host does not have, such as warnings of vulnerable
   dependencies, always gives it. `spawner` starts a program with no shell, and Windows starts no `.cmd` that way: a
   program that is one there, as many written in Python or Node.js are, is started by its interpreter, with its script as
   the first argument.
4. Name no secret and ask for none: the program has its own sign-in, which the person makes.
5. Add a test of your own for how you read the host's answers, as `modules/github/github.test.ts`.
6. Add the module to the table of modules in `README.md`, and run `node --test` and `pnpm check`.

The tests start no request: they prove that the module keeps the contract, and not that the host answers as you expect.
Try `honsha doctor` in a repository of that host before you rely on it.

A host without a program of its own leaves out `program` and `refuses`. Then the guards cannot see a merge that a session
makes there by another way, and the host's protection of the default branch is the one control.
