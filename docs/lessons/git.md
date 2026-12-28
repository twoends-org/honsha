# Lessons: git

## 2026-12-24

- Symptom: a name that holds a double quote, a backslash or a control character came from git in quotes and escapes: it matched no pattern of the dependency files, and the coverage gate counted no line of such a file, whose +++ header it could not read.
- Cause: core.quotepath=false, which base/git.ts sets, leaves raw only the letters beyond ASCII; -z leaves unquoted the names that ls-files, --name-only and --name-status list, and never those in the headers of a patch, which is text.
- Do: take a list of names from mustGitNames, or a diff's from mustDiffNames; read a +++ header in both forms, undoing git's escapes on UTF-8 bytes, as addedLines in modules/quality/changed.ts does; show a reader a name through asPath of base/text.ts, which quotes it and sets it as code.

## 2026-12-24

- Symptom: in a test, git update-index --add --cacheinfo refused a path that holds a double quote, with error: Invalid path.
- Cause: core.protectNTFS, on by default, keeps out of the index a name that NTFS cannot hold; and no such file can be made on Windows to add the usual way.
- Do: make the commit from a blob that git already holds, with git -c core.protectNTFS=false update-index --add --cacheinfo and the same option on the commit, as the test of odd names in base/gates.test.ts does.

## 2026-12-24

- Symptom: a test of a name that git quotes needed a real file, as the coverage gate and the doctor read the working folder, and Windows refuses a double quote, a backslash or a control character below 32 in a name.
- Cause: DEL, \u007f, is a control character that git quotes as \177, and Windows, Linux and macOS all allow it in a file name.
- Do: name with \u007f the file of a test that git has to quote and that must be on disk, as the tests of odd names in coverage.test.ts and doctor.test.ts do; for the other characters build the commit with update-index.

## 2026-12-24

- Symptom: a merge commit that git commit --no-edit made after the conflicts were resolved held git's lines # Conflicts: and the names of the files in its message.
- Cause: git writes those lines as comments in MERGE_MSG, and strips comments only from a message that it opens for editing: with --no-edit it cleans up whitespace alone.
- Do: finish a merge with git commit --no-edit --cleanup=strip, as workUpdate in modules/flow/update.ts does and tells the session to.

## 2026-12-24

- Symptom: a folder of state kept for a worktree while git's folder of it was still there would have given the worktree, removed and added again at its path, the live state of another worktree.
- Cause: git gives a worktree added under the last name of one removed that one's folder, .git/worktrees/<name>, and the first, added again while the name is taken, <name>1: the folder that held the old state is there and belongs to another.
- Do: keep what git answered for a worktree with what its .git was when git was asked, its path and the text of the file that names gitdir, and ask git again where that changed, as stateFolder in base/project.ts does.

## 2026-12-24

- Symptom: a value of core.hooksPath that ended with a CR was read as the folder without it, so the doctor said ok of a copy where git found no hook and ran none.
- Cause: the answer of git was taken less /\r?\n$/, which takes a CR of the value too; git ends its answer with LF alone, on Windows as elsewhere.
- Do: read a value or a path that git holds with gitValue in base/git.ts, which takes the final LF and nothing else, and try a value with a space, a tab and a CR at its ends.

## 2026-12-24

- Symptom: the test of a close whose push fails, with credentials in origin's address, passed before withoutCredentials was written, and a reviewer found that nothing held the close to the rule.
- Cause: a git of today takes the user and the word out of an address itself where it says why a push failed; an older git, or a helper's own line, may not.
- Do: have the remote itself say an address, by a pre-receive hook of a bare repository that refuses the push, as the test of the close in modules/flow/close.test.ts does: git hands on what a remote says as it is, and the test fails without the rule.

## 2026-12-24

- Symptom: a change was missing from a round's patch, from its list of files or from the scan for secrets, though the commits held it, and nothing said so.
- Cause: git shows a diff as the repository's attributes, its .gitmodules and the configuration say, and so does the git that gitleaks starts; one older than 2.41 takes no notice of GIT_ATTR_SOURCE and does not say it.
- Do: ask for a diff with diffArgs or mustDiffNames in base/git.ts; give a program that starts git by itself what attributesPassedOver there gives, in its environment, and say what was not read where that is null.

## 2026-12-24

- Symptom: a command that ran a plain git fetch origin, to see the branches that other works pushed, would have brought back the refs that honsha work clear had cleared, and kept naming the branches that the host had deleted.
- Cause: the fetch writes every branch of origin under refs/remotes/origin and prunes none; git takes no pattern of refs without a place to write them (invalid refspec), so the commits alone cannot be asked for in one go.
- Do: ask git ls-remote --heads which branches origin has now, and fetch the ones whose commits are missing by their names with --refmap= and no place to write, as askOrigin in modules/dependencies/branches.ts does: no ref moves.

## 2026-12-24

- Symptom: a branch that the host had merged by a squash was still told as not merged, once the default branch changed one of its files again, or where the squash joined the file with what another change had made of it.
- Cause: a squash that joins two changes leaves no commit that holds the file as the branch left it, so no comparison with a commit finds it; and to merge the branch into past commits passes over one still open whose file moved, or whose change was taken back.
- Do: ask one git merge-tree --write-tree of the branch into the default branch as it is now, and read what it changes and what is in conflict, as mergeOf in modules/dependencies/branches.ts does. Lines that changed again since a squash stay in conflict, as in a branch still open.
