# Lessons: git

## 2026-12-12, 0007-gates-read-the-change

- Symptom: git diff --name-only gave back a name that holds a double quote, a backslash or a tab in quotes and escapes, and it matched no pattern of the dependency files.
- Cause: core.quotepath=false, which scripts/lib/git.ts sets, leaves alone only the letters beyond ASCII; git still quotes a name that holds those characters, unless its output is ended by NUL.
- Do: read a list of names from git with mustGitNames in scripts/lib/git.ts, which ends them by NUL and trims none, wherever a name is matched against a pattern; and quote a name where a reader is shown it, as sensitiveReasons in scripts/lib/review.ts does.

## 2026-12-12, 0007-gates-read-the-change

- Symptom: in a test, git update-index --add --cacheinfo refused a path that holds a double quote, with error: Invalid path.
- Cause: core.protectNTFS, on by default, keeps out of the index a name that NTFS cannot hold; and no such file can be made on Windows to add the usual way.
- Do: make the commit from a blob that git already holds, with git -c core.protectNTFS=false update-index --add --cacheinfo and the same option on the commit, as the test of odd names in scripts/commands/gates.test.ts does.

## 2026-12-12, 0014-tracked-names-as-git-holds-them

- Symptom: the coverage gate counted no line of a file whose name holds a double quote, a backslash or a control character: git diff wrote its +++ header as "b/..." in quotes and escapes, which was not read.
- Cause: -z ends by NUL and leaves unquoted the names that ls-files, --name-only and --name-status list; a patch is text, and git quotes in its headers a name that holds a double quote, a backslash or a control character whatever -z says; core.quotepath=false leaves raw only the letters beyond ASCII.
- Do: read a name from a patch's +++ header in both forms, undoing git's C and octal escapes on UTF-8 bytes, as addedLines in scripts/lib/changed.ts does; take every other list of names from mustGitNames.

## 2026-12-12, 0014-tracked-names-as-git-holds-them

- Symptom: a test of a name that git quotes needed a real file, as the coverage gate and the doctor read the working folder, and Windows refuses a double quote, a backslash or a control character below 32 in a name.
- Cause: DEL, \u007f, is a control character that git quotes as \177, and Windows, Linux and macOS all allow it in a file name.
- Do: name with \u007f the file of a test that git has to quote and that must be on disk, as the tests of odd names in measures.test.ts, assess.test.ts and doctor.test.ts do; for the other characters build the commit with update-index.

## 2026-12-12, 0017-review-base-and-pack-names

- Symptom: honsha review put in a work's pack, as its own, the changes of six other works that the work had brought in from origin/main after the person merged them on GitHub, and its reviewers read them all.
- Cause: the base was the merge base with the local main, which follows the host only at honsha work new; and each command and gate took a merge base of its own.
- Do: take a work's base with workBase in scripts/lib/project.ts, once per command, and hand that commit to every gate and choice; a round keeps in its meta.json the base that it read from, and stands only on the same one.

## 2026-12-14, 0023-clear-merged-works

- Symptom: on Windows, git worktree remove of a worktree that held a junction to a folder outside it deleted the files of that folder, and said nothing of it.
- Cause: Git for Windows's recursive removal goes into a junction as into a folder; Node.js's rmSync removes the junction itself and follows no link.
- Do: delete a worktree's folder first with deleteFolder in scripts/lib/worktrees.ts, then run git worktree remove on the folder that is gone, which only forgets it, as removeWorktree and the scan's copy do; never let git delete a worktree's folder that is there.

## 2026-12-14, 0026-work-update

- Symptom: a merge commit that git commit --no-edit made after the conflicts were resolved held git's lines # Conflicts: and the names of the files in its message.
- Cause: git writes those lines as comments in MERGE_MSG, and strips comments only from a message that it opens for editing: with --no-edit it cleans up whitespace alone.
- Do: finish a merge with git commit --no-edit --cleanup=strip, as workUpdate in scripts/commands/work.ts does and tells the session to.
