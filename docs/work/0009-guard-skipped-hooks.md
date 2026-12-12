# 0009 The shell guard refuses a commit, a merge or a push that skips the plugin's git hooks

- Lane: planned
- Status: closed
- Branch: work/0009-guard-skipped-hooks
- Backlog: 0015
- Opened: 2026-12-12
- Closed: 2026-12-12

## Intent

> Close as many entries of the backlog as possible, as fast as possible, in parallel too. This work carries out entry
> 0015: today the shell guard refuses the option that skips git's hooks on a push only, so a commit made with it gets
> past the secret check and the commit check.

## Scope

In:

- In `scripts/lib/gate.ts`: refusals for `git commit` and `git merge` as for `git push`; unique abbreviations of
  `--no-verify`; `-n` inside a commit's bundles of short options; `core.hooksPath` among git's own options;
  `GIT_CONFIG_*` in the line; `git config` setting `core.hooksPath`.
- `gitCommand` skips the values of git's global options.
- `commandsOf` takes up the outer command again after a `$( … )` or backtick substitution.

Out:

- The shell writing `.git/hooks` (the start hook places the hooks again).
- git aliases, and `include.path`.
- `--no-verify` on rebase or am: those hooks are not the plugin's.
- The person's own shell, and the pre-push guard.

## Acceptance criteria

1. A commit line is refused (exit 2, with what to do instead) with `--no-verify`, `--no-veri`, `--no-verif`, `-n`,
   `-nm x`, `-anm x`, and with `--no-verify` or `-n` after a `-m "$(cat <<'EOF' … )"` message.
2. `git merge --no-verify` is refused; `git push --no-verify`, `--no-veri` and `--no-verif` are refused.
3. A commit, merge or push with `-c core.hooksPath=…`, `--config-env=core.hooksPath=…` or `GIT_CONFIG_…` in the line
   is refused; `git config [--local|--global] core.hooksPath <value>` and `git config set core.hooksPath …` are
   refused; reading or unsetting it goes on.
4. Global options with a separate value (`--git-dir`, `--work-tree`, `--namespace`, `--config-env`, `--super-prefix`,
   `-c`, `-C`) do not hide the subcommand.
5. These go on: `git commit -m`, `-am`, `-mnothing`, `-F`, `--amend`, `--fixup HEAD`, `--verify`; a message that names
   `-n`, `--no-verify` or `core.hooksPath`; `git push -n`, `git merge -n`, `git merge --no-verify-signatures`; every
   existing test of `gate.test.ts` and `hook-shell.test.ts`, unchanged.
6. In `hook-shell.test.ts`, `git commit --no-verify -m "feat: x"` ends with 2 and `git commit -m "feat: x"` with 0.
7. The README and the description in `hooks/hooks.json` say it; `honsha verify` passes; the evals have run once.

## Plan

1. Tests first in `scripts/lib/gate.test.ts` for each criterion; they fail today because `shellRefusal` reads `push`
   alone, matches the exact `--no-verify` alone, and `gitCommand` takes `.git` of `--git-dir .git` for the subcommand.
2. Test first: `git commit -m "$(cat <<'EOF' … )" --no-verify` is refused; `commandsOf` today ends the commit at `$(`.
   Change `commandsOf` so that the outer command takes its words up again after the substitution closes, the
   substitution standing as a marked word; `pushRefusal` leaves marked words out when it counts the branches a push
   names, so that `git push origin "$(git branch --show-current)"` on main stays refused.
3. `gitCommand` returns git's own options too, skipping separate values.
4. `skipsHooks(subcommand, options, rest, line)`, used by `shellRefusal` for push, commit and merge; for commit, read
   bundles of short options up to a letter that takes a value, and skip the value of options that take one; anchor
   `--no-veri(f|fy)?` so that `--no-verify-signatures` goes on; the rule for `git config`; one message for each.
5. The line in `scripts/hook-shell.test.ts`; the comment of `shellRefusal`, the README and `hooks/hooks.json`.
6. `honsha verify` and the evals once.

Assumptions: git takes unique abbreviations of long options (checked with git 2.53); the session commits through its
shell tool.

What could go wrong: the change to `commandsOf` breaks another refusal (the existing suite guards them); a rare false
refusal of a line that sets `GIT_CONFIG_*` for another reason.

Set aside: aliases and the other deliberate tricks named under Out.

Approved: Yes, I approve everything: the seven works of the wave, with their lanes, plans and recommended choices.

## Outcome

### What changed

- The shell guard (`shellRefusal` in `scripts/lib/gate.ts`) refuses a commit with `--no-verify`, `--no-veri`,
  `--no-verif`, or `-n` alone or in a bundle of short options, read up to the letter that takes a value, with the
  values of the options that take one and what follows `--` left out; a merge or a push with `--no-verify` or those
  abbreviations, while `--no-verify-signatures`, `git push -n` and `git merge -n` go on; a commit, a merge or a push
  whose git options set `core.hooksPath`, or whose line holds a `GIT_CONFIG_` variable (in any case, since Windows
  reads variables so); and a `git config` that sets `core.hooksPath`, while reading or unsetting it goes on, where
  `--get…` or `--unset…` is an option and not the value of another (`--comment`, `--file` and the like). Each of push,
  commit, merge and config has its own message, which says what to do instead. For a push, `core.hooksPath` is now
  read among git's own options alone, as for the other two, so that a message that names it goes on.
- A long option of `git commit` or `git config` that takes a value is known whole or by the start of its name that
  git takes for it (`--mess`, `--comm`), and the next word is its value only where the word, as the line gives it, is
  the option and nothing more: `-m"$(cat msg)"` carries its value, and the word after it is read.
- `gitCommand` skips the values of `--git-dir`, `--work-tree`, `--namespace`, `--config-env`, `--super-prefix`,
  `--attr-source`, `-c` and `-C`, and gives git's own options too.
- `commandsOf` takes the outer command up again after a `$( … )` or backtick substitution, which stands in its word as
  `SUBSTITUTED`; a substitution that never closes ends with the line, the `)` of a pattern of a case inside one does
  not close it, and one that stands alone before a command's name, or among git's own options, is passed over.
  Wherever the guard reads a word to refuse a line (the program's name, git's subcommand and options, `--no-verify`,
  the force, the branches of a push, `core.hooksPath`, the words of `gh`), it reads the word as it is written, without
  the mark (`literal`), so `git push --no-verify$(true)` and `claude$(true) -p` are refused. `pushRefusal` leaves out
  of its count only a destination (after `:`, or the whole word) that a substitution gives, so
  `git push origin "$(git branch --show-current)"` on the default branch is still refused, and
  `"$(git branch --show-current):main"` is refused as a push to it.
- The README's shell guard and the description in `hooks/hooks.json` say so, and the lesson `shell-guard` says how a
  glued value is read.

### Deviations

- The case in `scripts/hook-shell.test.ts` is a new test of its own, not a line added to an existing test, so that
  every existing test stays unchanged as criterion 5 asks.

### Left over

- `commandsOf` drops a word that is empty, so `git config core.hooksPath ""` reads as a read and goes on. Keeping
  empty words would change how every refusal reads a line, so it is outside this work.

### Review

- Round 1, on 30c985f: reviewer pass (3 low); security-reviewer pass (3 low)
- Round 2, on a79e121: reviewer fail (1 medium); security-reviewer pass (1 low)
- Round 3, on 88c3f31: reviewer pass (1 low); security-reviewer pass (2 low)

What the last round left open, in the reviewers' words:

**reviewer**, findings:

> 1. [low] scripts/lib/gate.ts:113 — `endWord` counts a word `case` as opening a case wherever every word before it matches `BEFORE_NAME`, and the word is counted after its quotes are taken out. The shell takes `case` as a reserved word in neither of two places. It does not after `env`, `command`, `exec`, `nohup`, `xargs` or an assignment (`x=1 case` runs a program named `case`). It does not when the word is quoted or escaped either (`"case"`, `\case`). In both, `cases` stays above zero, and the `)` that closes the substitution at scripts/lib/gate.ts:176 ends a command instead. So the words after it no longer belong to the outer command. With `git commit -m "$(env case)x" --no-verify`, `--no-verify` lands inside a word that the parser wrongly reads as still in a quote, and nothing is refused. bash runs the commit with the message `x` and without hooks. The same goes for `esac` after `env` inside a case, which closes the count too early. It is low because only a deliberate line does it, and the guard says it is no boundary. The fix is to count `case` and `esac` only when no word comes before them but the shell's own keywords (`!`, `if`, `then`, `do`, `else`, `elif`, `while`, `until`, `{`, `time`), and only when they were written unquoted.

**security-reviewer**: what it left open is not written here, since anyone can read this repository (`public` in `honsha.json`). Its report is on the machine that made the review, in the plugin's folder inside git's own.

### Verification

- `pnpm check`: passed
- `mkdir -p coverage && node --test --experimental-test-coverage --test-reporter=dot --test-reporter-destination=stdout --test-reporter=lcov --test-reporter-destination=coverage/lcov.info`: passed
- gitleaks: no secret in the work's commits
- coverage: the tests run 100% of the 205 lines that the change adds and the coverage report counts, and the profile asks for 90%

Verified on commit 88c3f31, 2026-12-12, by `honsha work close`.
