# 0014 Read tracked names as git holds them in the assessment, the doctor and the coverage gate

- Lane: planned
- Status: closed
- Branch: work/0014-tracked-names-as-git-holds-them
- Backlog: 0052
- Opened: 2026-12-12
- Closed: 2026-12-12

## Intent

> Close as many entries of the backlog as possible, as fast as possible, in parallel too. This work carries out entry
> 0052: the gates now read the changed files through mustGitNames in scripts/lib/git.ts, which ends the names by NUL
> and trims none; three places still read names from git split on a line feed: the assessment
> (scripts/commands/assess.ts, git ls-files), the doctor (scripts/commands/doctor.ts, git ls-files) and the coverage
> gate (scripts/lib/changed.ts), which leaves out a file whose name git had to quote. A name that holds a double quote,
> a backslash or a control character arrives quoted, so it matches no pattern there, and the assessment's pack now
> shows it quoted twice. Read them with mustGitNames, as the lesson in docs/lessons/git.md says.

## Scope

In:

- The assessment (`scripts/commands/assess.ts`) and the doctor (`scripts/commands/doctor.ts`) read the tracked files
  with `mustGitNames(root, "ls-files")`.
- `folderCounts` in `scripts/lib/assessment.ts` quotes a folder name that needs it, since names now come unquoted.
- The coverage gate: `addedLines` in `scripts/lib/changed.ts` reads the `+++` header in git's quoted form too, and
  unquotes it; git quotes names in a patch even with `-z`, so `mustGitNames` cannot serve there.
- The names that `scripts/commands/measures.ts` shows are quoted.
- `shownName` in `scripts/lib/review.ts` is exported: the one way a name is quoted for a reader.

Out:

- The other git calls of `scripts/`, which test for emptiness, read ref names or commit ids, or read names that the
  plugin makes from a checked slug.
- The doctor's ENOENT on a tracked pipeline missing from the working folder, and the trimmed `SF:` names of the
  coverage report: both go to new backlog entries.

## Acceptance criteria

1. `addedLines` reads a `+++ "b/…"` header and unquotes `\"`, `\\`, `\t`, `\n` and the other C escapes, octal escapes
   (`\177`, and a multi-byte run such as `\303\251` as `é`), and a label followed by git's tab.
2. `addedLines` still adds no line for a removed file or a binary file.
3. A work that adds 10 lines to `src/odd\x7f.js`, with the tests running 8 of them, is stopped at the 90% minimum by
   `honsha work check`, whose message names the file quoted, `"src/odd\u007f.js" 9-10`.
4. In what `workCoverage` packs, a name that holds a control character, `"` or `\` is quoted by `shownName`, in the
   lines run by no test and in the line of files not in the coverage report.
5. `folderCounts` quotes a folder that holds a control character, `"` or `\`.
6. With `.github/workflows/check\x7f.yml` tracked, the security pack names it as CI or deployment, quoted, its folder
   line is `` `.github/` (1) ``, and the pack holds no `\177`.
7. For a project with `provider: "other"` and `verify: ["mvn verify"]` whose `.github/workflows/check\x7f.yml` runs
   `mvn verify`, `honsha doctor` says that a pipeline of the repository runs it.
8. No other git call of `scripts/` changes, and `honsha verify` passes.

## Plan

1. Export `shownName` (behaviour unchanged; already tested).
2. Test first for `folderCounts` in `scripts/lib/assessment.test.ts`; then sort on the raw names and pass each folder
   through `shownName` when its line is written.
3. Test first in `scripts/commands/assess.test.ts` (criterion 6); then `mustGitNames` in `assess.ts`.
4. Test first in `scripts/commands/doctor.test.ts` (criterion 7); then `mustGitNames` in `doctor.ts`.
5. Test first in `scripts/lib/changed.test.ts`: split the existing test that encodes today's behaviour for quoted
   names, and add the headers of criterion 1; then a quoted branch in the `+++` pattern and a private `unquoted()` that
   works on UTF-8 bytes; the doc comment, which says a quoted file is left out, is rewritten.
6. Tests first in `scripts/commands/measures.test.ts` (criteria 3 and 4); then `measures.ts` maps the names it shows
   through `shownName`.
7. Lessons in `docs/lessons/git.md`: names in a patch are quoted even with `-z`; DEL is a character git quotes that
   Windows, Linux and macOS allow in a file name, so a test can make a real file with it.
8. Grep `scripts/` again for other lists of names, and `honsha verify`.

Assumptions: NTFS and Git for Windows accept DEL in a file name (where not, the tests build the commits with
`update-index`, as the lesson says); `scripts/lib/git.ts` always passes `core.quotepath=false`.

What could go wrong: a wrong unquote files a name under a wrong name (the unit test of each escape guards it); a true
name shown raw could forge lines in a pack (every place that shows one quotes it).

Set aside: one diff per file; matching `--name-only -z` to the patch by order; `git check-attr --stdin` as an
unquoter.

Approved: Yes, I approve everything: the seven works of the wave, with their lanes, plans and recommended choices.

## Outcome

### What changed

- The assessment and the doctor read the tracked files with `mustGitNames(root, "ls-files")`. A name that git quotes
  now matches the patterns it should: the security pack names `.github/workflows/check\x7f.yml` as CI or deployment,
  under the folder `.github/`, and the doctor finds that pipeline. The pack quotes such a name once, through
  `shownName`.
- `folderCounts` passes each folder through `shownName` when it writes the folder's line, and still sorts on the raw
  names.
- `addedLines` reads a `+++ "b/…"` header too. Its private `unquoted()` undoes git's C and octal escapes on UTF-8
  bytes, so the coverage gate counts the lines of such a file. Before, it left the file out.
- The names that the coverage gate shows go through `shownName`, both the lines run by no test and the files not in
  the report. `shownName` is now exported from `scripts/lib/review.ts`: the one way that the plugin quotes a name for
  a reader.
- Two lessons in `docs/lessons/git.md`. Git quotes the names in a patch even with `-z`. DEL is a character that git
  quotes and that Windows, Linux and macOS allow in a file name, so a test can make a real file with it.

### Deviations

- Steps 1 and 2 are one commit. knip refuses an export that only its own file uses, so `shownName` was exported in the
  same commit as its first use, in `folderCounts`.

### Left over

- New backlog entry: the doctor throws ENOENT when a tracked pipeline is missing from the working folder, because it
  reads every pipeline from disk.
- New backlog entry: `parseLcov` trims the name on each `SF:` line, so a file whose name starts or ends with a space
  is filed under another name.
- The grep of step 8 found one more list of names shown to a reader: the `## Files` section of the review pack. There,
  `git diff --name-status` in `scripts/commands/review.ts` writes names in git's own quoting (`\177`), not in
  `shownName`'s. It forges no line and matches no pattern, and criterion 8 keeps it as it is.

### Review

- Round 1, on e023d65: reviewer pass (1 low); security-reviewer pass
- Round 2, on 14df123: reviewer pass; security-reviewer pass

What the last round left open, in the reviewers' words:

**security-reviewer**: what it left open is not written here, since anyone can read this repository (`public` in `honsha.json`). Its report is on the machine that made the review, in the plugin's folder inside git's own.

### Verification

- `pnpm check`: passed
- `mkdir -p coverage && node --test --experimental-test-coverage --test-reporter=dot --test-reporter-destination=stdout --test-reporter=lcov --test-reporter-destination=coverage/lcov.info`: passed
- gitleaks: no secret in the work's commits
- coverage: the tests run 100% of the 44 lines that the change adds and the coverage report counts, and the profile asks for 90%

Verified on commit 14df123, 2026-12-12, by `honsha work close`.
