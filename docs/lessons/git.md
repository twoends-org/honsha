# Lessons: git

## 2026-12-12, 0007-gates-read-the-change

- Symptom: git diff --name-only gave back a name that holds a double quote, a backslash or a tab in quotes and escapes, and it matched no pattern of the dependency files.
- Cause: core.quotepath=false, which scripts/lib/git.ts sets, leaves alone only the letters beyond ASCII; git still quotes a name that holds those characters, unless its output is ended by NUL.
- Do: read a list of names from git with -z and split it on NUL wherever a name is matched against a pattern, as changedSince in scripts/commands/gates.ts does.

## 2026-12-12, 0007-gates-read-the-change

- Symptom: in a test, git update-index --add --cacheinfo refused a path that holds a double quote, with error: Invalid path.
- Cause: core.protectNTFS, on by default, keeps out of the index a name that NTFS cannot hold; and no such file can be made on Windows to add the usual way.
- Do: make the commit from a blob that git already holds, with git -c core.protectNTFS=false update-index --add --cacheinfo and the same option on the commit, as the test of odd names in scripts/commands/gates.test.ts does.
