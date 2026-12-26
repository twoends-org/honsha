# Conventions

## Key facts

- **Naming**: files and folders in lower case with hyphens; a test sits beside its file as `<name>.test.ts`, or as
  `<name>.windows.test.ts` where it is to run on Windows, and what the
  tests of a module share is in `<name>-testing.ts` or `testing.ts`; imports name the `.ts` file itself.
- **Boundaries**: `base/` imports nothing of `modules/`, and a module nothing of another; `dev/` is imported by nothing. A
  test holds them (`dev/shape.test.ts`), and these too:
  - Git is started by `base/git.ts` alone, and any other program through `base/programs.ts`, by the host's name and never
    by one that a project's folder holds.
  - A diff between commits takes its arguments from `diffArgs`, or its names from `mustDiffNames`, so that no attribute of
    the repository and no setting keeps a change out of it.
  - A `module.ts` declares, and loads the code only when it is called: a hook runs at every action of a session.
- **Validation**: at the edge, once. The profile in `base/profile.ts`, each key by the module that owns it; what the
  platform gives a hook through `readInput`; the plugin's own records through `readRecord`; an agent's answer and a
  lesson's form in the module that reads them; a command's arguments in its `module.ts`. A text of a file that a command
  prints goes through `oneLine` or `shownName` of `base/text.ts`: it opens no line of the plugin's own.

## Commits

Conventional Commits: `<type>(<scope>): <subject>`, the subject imperative, lower case, with no full stop; the scope is
the module, and is left out where the change is of none.

## Rules

- Every script opens with a comment that says what it is for, but a file of tests, which is named after what it holds: the
  code is read by sessions and by reviewers that start with a fresh context.
- No syntax that would need a build (`erasableSyntaxOnly`, strict, no unchecked index).
- `pnpm check` passes: the types, the lint, nothing exported or installed and never used, the format.
- The tests say what the scripts do, and run in a home and a git of their own (`base/testing.ts`). What they wait for is
  the start of a program: take a repository from the helpers, which copy one made once (`copyOfOne`), have a command ask
  git nothing twice, and split a file of tests that grows long, since the files run together.
- No test starts PowerShell: a change of `bin/honsha.ps1` gives the person one line to run there, with what it should
  print.
- The trials with a model (`evals/`) cost money and run on the person's yes alone: `pnpm evals --runs 1 --ablation none`,
  for a change of a skill, of an agent or of what a command tells a session.
- What the plugin writes for sessions and for people is in English, and names no person's project, no client, no machine
  and no technology of the projects that it serves.
- The documents say what is so now, each fact in one place, and nothing of how it came to be: that is git's. A change
  corrects those that it makes untrue.
- A text that a session has to follow is a last resort. What can be a command, a check or a test is one: it costs a
  session nothing to read, and cannot be misread.
- `node dev/linux.ts` runs the whole suite in a Linux container from another system, on the commit that is there: on Windows
  the suite waits for the start of git, and takes many times as long. The container reads git's folder and writes nothing
  of the machine. Its image (`dev/linux.Dockerfile`) is named by its digest and holds the scanners of the pipeline, which a
  test compares, and is built once for each text of that file. Where Docker does not run, the suite runs on the machine: the
  last line that the script prints says where it ran, and why. A container takes three tenths of Docker's memory at most,
  so that two sessions run theirs side by side and none waits for the other. Where all the processors are taken, it weighs half of what
  another container of the machine does.
- On Windows only the files named `*.windows.test.ts` run, by a command of `verify`: what behaves otherwise there. That is
  how a program is started, hidden and ended, a path and its drive, the shell, the launcher, a file held open, a link and
  a right. The name is the whole mark: a test of such a thing goes in a file of that name, and most run in the container
  too. `dev/shape.test.ts` refuses a script that asks for `win32` with no such file beside it, and a test of another file
  that asks for it, but to be skipped there. The container fails where it skips a test of another file, which would run
  nowhere (`dev/skipped.ts`). The tests of the page have the name too (`dev/page.windows.test.ts`), since the container has
  no browser.
- So nobody tries on Windows what is in no such file: what fails there alone is seen in use, and the test of its correction
  goes in one.
- The pipeline (`.github/workflows/check.yml`) runs on Linux: each action is held to a commit and each scanner to the
  digest of its file. Before the checks, `dev/scans.ts` reads the whole history for secrets and the dependencies for known
  vulnerabilities.
- What the host covers already is not done here too. Before a guard or a check is added or made finer, see whether a
  setting of the host stops the same thing: where one does, `honsha host` asks for that setting, and nothing is built
  beside it.
- A version of a package younger than seven days is refused (`pnpm-workspace.yaml`), in the lockfile too: one that was
  tampered with is most often withdrawn within hours. `dev/release-age.test.ts` holds the file to its three settings, so
  an exception is a change of that test too, on the person's yes, and goes as soon as its version is old enough.

- A change of the form of what the plugin writes in a project counts one more in `FORMAT`, brings the `steps` of the modules
  that keep it, and goes on reading the form before: a project is upgraded by a change of its own, and works until then.

### Not to be proposed again

Each opens again only where the person opens it, or on the condition said.

- Cards of practice for a technology, a `model:` in the agents, coverage in formats other than LCOV.
- An option that skips a check, a size threshold for the quick lane, a limit of rounds in a review.
- A proof that the person typed their yes, a session that starts others, a watch on the pull requests: the platform and
  the host do each of these.
- A sturdier shell guard, or the hunt for the rare forms that it does not read.
- A detector of duplicates, but for the sentences that `honsha upkeep` compares.
- A store of lessons for what is proposed to the plugin, and a list of what is left over.
- A project in a folder inside its repository, which every command refuses: until a repository holds more projects than
  one.
- Windows in the plugin's pipeline.
