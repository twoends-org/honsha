# Conventions

## Key facts

- **Naming**: files and folders in lower case with hyphens; a test sits beside its file as `<name>.test.ts`, or as
  `<name>.windows.test.ts` where it is to run on Windows, and what the
  tests of a module share is in `<name>-testing.ts` or `testing.ts`; imports name the `.ts` file itself.
- **Boundaries**: `base/` imports nothing of `modules/`, and a module nothing of another; `dev/` is imported by nothing. A
  test holds them (`dev/shape.test.ts`), and tests hold these too, there, in `base/git.test.ts` and in
  `base/programs.windows.test.ts`:
  - Git is started by `base/git.ts` alone, but where `honsha doctor` asks for its version (`base/tools.ts`) and inside the
    container of the tests (`dev/linux.ts`). Any other program starts through `base/programs.ts`, by the host's name and
    never by one that a project's folder holds.
  - A diff between commits takes its arguments from `diffArgs`, or its names from `mustDiffNames`, so that no attribute of
    the repository and no setting keeps a change out of it. One log alone names files by arguments of its own, that of
    the commits of a merged work (`modules/flow/merged.ts`), and what the scan for secrets reads is shown in a git folder
    apart, with no setting and no attribute (`gitApart`).
  - A `module.ts` declares, and loads the code only when it is called: a hook runs at every action of a session.
- **Validation**: at the edge, once. The profile in `base/profile.ts`, each key by the module that owns it; what the
  platform gives a hook through `readInput`; the plugin's own records through `readRecord`; an agent's answer and a
  lesson's form in the module that reads them; a command's arguments in its `module.ts`. A text of a file that a command
  prints goes through `oneLine` of `base/text.ts`: it opens no line of the plugin's own. A path from the repository's
  root, which a commit names as it likes, goes through `asPath` there wherever a line of the plugin's own names it, one
  that the profile or a document gives too, so that it stands as code. A text that the host or a database gives goes
  through `asData` there, and so do the name and the version of a package and a line that a package manager prints, but
  in a key that other programs read; and the error of the host's program, by `unknownBy` of `base/host.ts`. All that a
  command prints leaves by `base/cli.ts`, and all that a hook of the session prints by `base/hook.ts`: both have
  `printed` of `base/text.ts` escape what moves a terminal or turns the text around, but a tab and the end of a line.
  `dev/shape.test.ts` holds that no other script in TypeScript of `base/` and `modules/` prints by itself, but
  `base/supervise.ts`, whose output the `honsha` that started it reads. `base/start.mjs`, which can import neither, says
  words of the plugin's own alone. Git's hooks, each a script of `sh` by itself, write a `?` for such a sign, and for each
  byte outside ASCII of a line that is not UTF-8 from end to end. So a text that has to stay on one line, or to hide
  nothing from its reader, goes through the functions above all the same.

## Commits

Conventional Commits: `<type>(<scope>): <subject>`, the subject imperative, lower case, with no full stop; the scope is
the module, and is left out where the change is of none. The hook of `guards` holds each commit to a type that it knows, a
scope with no space, a subject that starts in lower case and no full stop, and lets a title pass that git writes itself, as
for a merge or a revert. The mood, and a scope that is a module, are the writer's to keep.

On `main` each work is one commit, which the host makes under the title of the pull request: the work's own, a plain
sentence behind its number, as `0001 Add the login`. One that breaks a form of `docs/programs.md` opens with `Breaking: `.

## Rules

- Every script opens with a comment that says what it is for, but a file of tests, which is named after what it holds: the
  code is read by sessions and by reviewers that start with a fresh context.
- No syntax that would need a build (`erasableSyntaxOnly`, strict, no unchecked index).
- `pnpm check` passes: the types, the lint, nothing exported or installed and never used, the format.
- The tests say what the scripts do, and run in a home and a git of their own (`base/testing.ts`). What they wait for is
  the start of a program: take a repository from the helpers, which copy one made once (`copyOfOne`), have a command ask
  git nothing twice, and split a file of tests that grows long, since the files run together.
- No test starts `bin/honsha.ps1`: a change of it gives the person one line to run there, with what it should
  print.
- The trials with a model (`evals/`) cost money and run on the person's yes alone: `pnpm evals --runs 1 --ablation none`,
  for a change of a skill, of an agent or of what a command tells a session.
- What the plugin writes for sessions and for people is in English, and names no person's project, no client, no machine
  and no technology of the projects that it serves.
- The documents say what is so now, each fact in one place, and nothing of how it came to be: that is git's. A change
  corrects those that it makes untrue.
- A text that a session has to follow is a last resort. What can be a command, a check or a test is one: it costs a
  session nothing to read, and cannot be misread.
- `node dev/linux.ts` runs the whole suite in a Linux container, on the commit that is there: on Windows the suite waits
  for the start of git, and takes many times as long. A Docker Desktop that is there and off is started, on the machine of
  whoever runs the script, which says so first, and is left running. Where Docker does not answer, in about three minutes
  from that start, the suite runs on the machine, and the last line says so. The container is given the commit in a bundle
  and nothing else of the machine, writes nothing there and has no network.
- On Windows only the files named `*.windows.test.ts` run: what behaves otherwise there, as how a program is started and
  ended, a path and its drive, the shell, a link and a right; and what asks the network, which the container has not.
  The name is the whole mark, and `dev/shape.test.ts` refuses a script that asks for `win32` with no such file beside
  it. The container fails where it skips a test of another file (`dev/skipped.ts`). What fails on Windows and is in no
  such file is seen in use, and the test of its correction goes in one.
- The pipeline (`.github/workflows/check.yml`) runs on Linux: each action is held to a commit and each scanner to the
  digest of its file. It runs on a pull request alone; a push to `main` begins none, since the host's rule takes there only
  what passed `check`. It runs the tests in four parts at once, each on a machine of its own. The first part does the rest
  too, before its tests: `dev/scans.ts` reads the whole history for secrets and the dependencies for known vulnerabilities,
  and then `pnpm check` runs. The job `check`, which a merge waits for, passes where every part did.
- What the host covers already is not done here too. Before a guard or a check is added or made finer, see whether a
  setting of the host stops the same thing: where one does, `honsha host` asks for that setting, and nothing is built
  beside it.
- A version of a package younger than seven days is refused (`pnpm-workspace.yaml`), in the lockfile too: one that was
  tampered with is most often withdrawn within hours. `dev/release-age.test.ts` holds the file to its three settings, so
  an exception is a change of that test too, on the person's yes, and goes as soon as its version is old enough.
- A change of the form of what the plugin writes in a project counts one more in `FORMAT`, brings the command that takes
  a project there, and goes on reading the form before: a project is taken there by a change of its own, and works until
  then.

### Not to be proposed again

Each opens again only where the person opens it, or on the condition said.

- Cards of practice for a technology, a `model:` in the agents, coverage in formats other than LCOV.
- An option that skips a check, a size threshold for the quick lane, a limit of rounds in a review, but the one that the
  skill `honsha:upkeep` sets to its own corrections.
- A proof that the person typed their yes, a session that starts others, a watch on the pull requests: the platform and
  the host do each of these.
- A sturdier shell guard, or the hunt for the rare forms that it does not read.
- A detector of duplicates, but for the sentences that `honsha upkeep` compares.
- A store of lessons for what is proposed to the plugin, and a list of what is left over.
- A project in a folder inside its repository, which every command refuses: until a repository holds more projects than
  one.
- Windows in the plugin's pipeline.
