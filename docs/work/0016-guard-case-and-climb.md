# 0016 The shell guard refuses a case inside a command substitution, and a climb with two dots out of the folders it lets through

- Lane: planned
- Status: closed
- Branch: work/0016-guard-case-and-climb
- Backlog: 0058
- Opened: 2026-12-12
- Closed: 2026-12-13

## Intent

> Go on with the next entries of the backlog: close as many as possible, as fast as possible, in parallel too. This
> work carries out two of them.
>
> Entry 0058: "Left over by the work 0013-pull-request-outcome on 2026-12-12: the shell guard lets through a line that
> names a path under the plugin's review, assessment, scans or pull-request folder, even one that then climbs out with
> two dots, so a removal of such a path can reach the whole plugin folder in git's, the person's word and the count of
> failed rounds included. Correct it for all the exceptions together."
>
> Entry 0062: "Left open by round 3 of the review of the work 0009-guard-skipped-hooks on 2026-12-12: the guard counts
> a case that opens inside a substitution when every word before it is an assignment or a wrapper, after its quotes are
> taken out. Bash takes it as a keyword elsewhere too (after time -p, coproc, function f) and not in places where the
> guard does (quoted, after env or command, as a pattern after ;;), and the guard misses the esac of an empty case. A
> line built for it can then hide a refused command. Count case and esac only where bash takes them as keywords, and
> never for a word that held a quote."

## Scope

In:

- In `scripts/lib/gate.ts`, `commandsOf` keeps no count of cases: the count, its place in `around` and the `)` that it
  took for the end of a pattern go, and a `)` inside `$(` always closes it.
- In a line of bash, a word that reads `case` or `esac`, however it is quoted, while a `$(` is open, makes the line one
  whose commands the guard cannot tell apart: `commandsOf` then gives null, and `wordRefusal` and `shellRefusal` both
  refuse such a line with a message of its own, which says that the guard cannot tell where the `$( )` ends, and to
  write the `case` outside it and pass its result through a variable. In PowerShell, where `case` is no word of the
  shell's, no word does that.
- The folders that the guard lets through (`review`, `assessment`, `scans`, `verify.log` and `pull-request` after
  `honsha`) are written once, for the exception of `WORD_HOLDERS` and for a new check in `wordRefusal`: a line that
  names one of them, in any form, and holds `..` as a part of a path anywhere in it (two dots that are a whole part of
  a path once the shell has taken its quotes out, so not the ranges `main..HEAD`, `HEAD^..` or `@{u}..`) is refused,
  with the message of the person's word, which gains a clause for it. By the person's decision after round 2, the
  rule is widened: such a line is refused too where it holds, outside single quotes, a sign by which the shell makes a
  path other than it is written: `$`, a backtick, a brace, `*`, `?` or `[`. A line that reads a report writes its path
  plainly, and the message says so.
- The comments of `commandsOf`, `WORD_HOLDERS` and `wordRefusal`; the README's shell guard; the description of the
  shell hook in `hooks/hooks.json`; a lesson in `docs/lessons/shell-guard.md`.

Out:

- `scripts/hook-shell.ts`, since `wordRefusal` already runs on every line in a project that has joined.
- `BEFORE_NAME` and how a command's name is found.
- A `case` outside `$( )`, at the start of a line, in brackets or in backticks, which the guard reads rightly today.
- The rest of its reading of quotes, here-documents and backticks, but for one thing that the person decided after
  round 3: PowerShell's quote signs, the typographic ones with the plain ones, are written once, as PowerShell knows
  them, and both the reading of the commands and the reading of the signs of expansion use them.
- What a line does inside the folders let through, which stay open to the shell as today, since the guard keeps the
  person's word and not the reviews.
- What a line computes as it runs, which no reading of its text can know (the README and `architecture.md` say that the
  guard is no boundary).
- `data-model.md` and `architecture.md`, which stay true.
- The empty word that 0009 left over.
- Findings 2, 3 and 4 of round 1, findings 1, 3 and 4 of round 3 and findings 1, 2 and 3 of round 4 of the security
  review, which were there before this work: they go to an entry of the hub's backlog, by the person's decision. By
  their decision after round 4, so do the findings of that kind of the later rounds, without asking them again.

## Acceptance criteria

1. In bash, a line where `case` or `esac` stands as a word inside `$( )` is refused with the new message, whatever else
   it holds: quoted or not; after `env`, `command`, an assignment, `time -p`, `coproc` or `function f`; as an empty case
   or as a pattern after `;;`; in a `$( )` inside another; and in a line that names nothing else that the guard
   watches, as `n=$(case $1 in a) echo 1;; esac)`. The six lines of today's test of a case inside a command are among
   them, the one that goes on today included.
2. A `case` outside `$( )` is read as today: `case $x in a) git push --force;; esac` is refused as a forced push, and
   `case $x in a) git status;; esac` goes on.
3. In PowerShell, where `case` is no keyword, the `)` ends the substitution: `Write-Host "$(case)x"; git push --force`
   is refused as a forced push, and `Write-Host "$(case)"` goes on.
4. A line that names a folder the guard lets through and holds `..` as a part of a path is refused with the message of
   the person's word: `rm -rf .git/honsha/review/..`, `rm -rf .git/honsha/pull-request/../*`,
   `rm -rf .git/honsha/assessment/x/../..`, `rm -rf .git/honsha/scans/../scheduled`, the same in a worktree's folder,
   `rm -rf "$(git rev-parse --git-path honsha)/review/.."`, `git rev-parse --git-path honsha/scans/.. | xargs rm -rf`,
   `cd .git/honsha/review && rm -rf ../*`, and in PowerShell `Remove-Item -Recurse .git\honsha\pull-request\..`.
5. A line that names such a folder and holds, outside single quotes, `$`, a backtick, a brace, `*`, `?` or `[` is
   refused with the same message, in bash and in PowerShell: `rm -rf .git/honsha/review/.{x,.}/*`,
   `rm -rf .git/honsha/review/..{x,}/*`, `rm -rf .git/honsha/review/..$()/*`, `rm -rf .git/honsha/review/..*/*`,
   `rm -rf .git/honsha/review/.[.]/*`, `rm -rf .git/honsha/review/$'\056\056'/*`,
   `cd .git/honsha/review && rm -rf "$OLDPWD"`, and in PowerShell
   ``Remove-Item -Recurse ".git\honsha\review\`u{2e}`u{2e}\*"``. A line that holds them inside single quotes alone goes
   on, as `gh pr create --title 'Why? {x} $y' --body-file .git/honsha/pull-request/0007-add-login.md`.
6. Two dots that are no part of a path count for nothing, so
   `cat .git/honsha/review/0007-add-login/1/reviewer.md && git log --oneline main..HEAD` goes on; so does every line
   that the tests let through today, but those that criteria 1 and 5 now refuse.
7. Through the hook, in a project that has joined, `rm -rf .git/honsha/review/..` and
   `n=$(case $1 in a) echo 1;; esac)` end with code 2 and the reason; outside one, both go on.
8. The README and `hooks/hooks.json` say it; `honsha verify` passes; the evals have run once.

## Plan

1. Tests first: in `scripts/lib/gate.test.ts`, the test of the `)` of a case's pattern becomes the test of criterion 1,
   which fails today; criterion 2, which passes today and keeps the rule off a `case` that the guard reads rightly;
   criterion 3, which fails today; criteria 4 and 5 beside the tests of the person's word, 4 failing today. In
   `scripts/hook-shell.test.ts`, criterion 6.
2. `commandsOf`: the count goes; in bash, a word that reads `case` or `esac` while a `$(` is open sets a flag, and the
   function then gives null; `wordRefusal` and `shellRefusal` refuse null with the new message, so that no caller reads
   such a line.
3. The folders let through, written once, serve the exception of `WORD_HOLDERS` and the check of `..`; the clause in
   the message of the person's word.
4. The comments; the README's shell guard, which names the climb beside the files of the person's word and says that a
   line it cannot read for sure is refused, as one with a `case` inside `$( )`; the description in `hooks/hooks.json`;
   a lesson in `shell-guard`: where the guard cannot read a construct as the shell does, it refuses the line rather
   than read the construct more finely.
5. `honsha verify`, and the evals once, since a hook tells the session something new.

What could go wrong: an ordinary line with `case` or `esac` inside `$( )` is refused. That should be close to never:
none of the plugin's shell files writes one, the text of a here-document is not read (a commit message among them), and
the substitutions that a session writes (`$(git …)`, `$(cat <<'EOF' …)`) hold none; the message says how to write it
instead. A line that reads a report and holds `..` elsewhere (`cd ..`, a relative path into another clone's folder) is
refused; the plugin prints its paths whole, with no `..`. A work whose title holds `..` standing alone would have its
printed `gh pr create` refused. After round 2, a line that reads a report and holds, outside single quotes, `$`, a
backtick, a brace or a glob's sign is refused too, as `ls .git/honsha/review/*/` or a report's path asked of git
through `$( )`; the message says to write the path plainly, and the plugin's own lines quote a title in single quotes.

Set aside: for 0062, the entry's own fix, to count `case` and `esac` only where bash takes them as keywords: it copies
bash's grammar of reserved words by hand, and each place it misses opens a hole again, as in the three rounds of 0009;
refusing such a line only where it names what the guard watches: it would rest on a second reading of the line's names,
with gaps of its own, and spare only lines that are rare already. For 0058, resolving `..` in each path before it is
matched: a climb that begins in another word, after a `cd` into a folder let through, has nothing to resolve against.

Approved: Yes, I approve everything: the eight works of the wave, with their lanes, plans and recommended choices, in two steps.

## Outcome

### What changed

- In bash, the shell guard refuses a line that holds `case` or `esac` as a word inside `$( )`, however it is quoted,
  with a message of its own that says to write the `case` outside it and pass its result on through a variable. It no
  longer counts cases: a `)` inside `$(` always closes it. In PowerShell no word does that, and a `case` outside
  `$( )` is read as before.
- The folders in the plugin's folder that the guard lets a line name (`review`, `assessment`, `scans`, `verify.log`,
  `pull-request`) are written once, in `scripts/lib/gate.ts`. A line that names one of them is refused with the
  message of the person's word, which now says so, where it holds `..` as a whole part of a path anywhere in it, or,
  outside single quotes, `$`, a backtick, a brace, `*`, `?` or `[`, in bash and in PowerShell alike. The message says
  that a line that reads a report writes its path plainly, with no expansion, brace or glob.
- The two dots are read with a quote or a backslash between them and around them, and count where the line's start
  or end, a space, a slash or a backslash, a comma, `=`, `:` or an operator of the shell bounds them; in a range such
  as `main..HEAD` or `HEAD^..` they count for nothing. A quote hides a sign of expansion only up to the first line end
  or `#` outside quotes, past which a comment or the text of a here-document may hold a quote that opens nothing.
- Two lines that the tests let go on before now fall under criterion 5 and are refused: a report's path asked of git
  through `$( )`, and `git log --oneline @{u}..` beside a report's path.
- PowerShell's quote signs are written once, as PowerShell knows them: from U+2018 to U+201B as a single quote and from
  U+201C to U+201E as a double one, beside the plain ones. The reading of the commands, its here-strings included, the
  reading of the signs of expansion and the two dots of a climb use them; bash keeps the plain ones. A typographic
  quote that closes a text of PowerShell's no longer hides a refused command or a sign of expansion after it.
- The README's shell guard, the description of the shell hook in `hooks/hooks.json` and two lessons of `shell-guard`
  say it.

### Deviations

- After round 1 of the review, the two dots were read with what the shell takes out of a word, and only as a whole part
  of a path; after round 2, by the person's decision, the rule took in the signs of expansion as the Scope and
  criterion 5 now say, and the two dots are read with the quotes and the backslash alone, since a line with any other
  such sign is refused.
- After round 3, by the person's decision, PowerShell's typographic quotes are read as quotes, as the Scope's Out now
  says, in the reading of the commands as well as in that of the signs of expansion.
- After round 5, 0015-checked-records-and-hook-input was merged, and the work brought `main` in with a merge: the
  README's shell guard holds what each of the two works says of it.

### Left over

- The guard still reads a few constructs otherwise than the shell does, as it did before this work. Applying this
  work's rule to them, to refuse what the guard cannot read as the shell does, is an entry of the hub's backlog.

### Review

- Round 1, on d0e4825: reviewer pass (4 low); security-reviewer pass (4 medium)
- Round 2, on 5edd238: reviewer fail (1 medium, 1 low); security-reviewer pass (2 medium)
- Round 3, on c8ea40e: reviewer fail (1 medium, 1 low); security-reviewer pass (4 medium)
- Round 4, on 3b3601a: reviewer fail (2 medium, 1 low); security-reviewer pass (3 medium)
- Round 5, on 7057112: reviewer pass; security-reviewer pass
- Round 6, on 68eddd3: reviewer pass; security-reviewer pass

What the last round left open, in the reviewers' words:

**security-reviewer**: what it left open is not written here, since anyone can read this repository (`public` in `honsha.json`). Its report is on the machine that made the review, in the plugin's folder inside git's own.

### Verification

- `pnpm check`: passed
- `mkdir -p coverage && node --test --experimental-test-coverage --test-reporter=dot --test-reporter-destination=stdout --test-reporter=lcov --test-reporter-destination=coverage/lcov.info`: passed
- gitleaks: no secret in the work's commits
- coverage: the tests run 100% of the 141 lines that the change adds and the coverage report counts, and the profile asks for 90%
- changed since the plan was approved, in commit c54ac32: Scope, Acceptance criteria, Plan

Verified on commit 68eddd3, 2026-12-13, by `honsha work close`.
