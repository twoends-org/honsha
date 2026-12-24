# Lessons: patterns

## 2026-12-24

- Symptom: a pattern that took the marks off the end of a word needed over a minute on one long line of marks, in text that a file of the repository holds.
- Cause: an unanchored run closed by $ is tried again from each of its characters, and so is a lazy part whose next sign it can take itself: the time grows with the square of the length.
- Do: on text of a file, trim a run with a loop from the end, and give each part of a pattern signs that the next part does not begin with, as modules/upkeep/gather.ts does; test it on a line of 200,000 characters.

## 2026-12-24

- Symptom: a check of pnpm-workspace.yaml that read only the list under its key let a young version in: the key quoted with an escape, a merge key, a list after a prettier-ignore comment, or a setting changed elsewhere in the file, which pnpm read and the check did not.
- Cause: a reader of lines sees one spelling of a key, where YAML has many, and Prettier leaves most of them as they are.
- Do: hold a small file of settings to its whole text, as dev/release-age.test.ts does, and refuse a hook such as a .pnpmfile beside it: a test that reads it line by line has to know every spelling that the parser takes.

## 2026-12-24

- Symptom: a pattern that looked for a word after the start of a line and some spaces needed over a minute on one line that held 200,000 carriage returns or line separators.
- Cause: with the flag m, ^ matches after a lone carriage return, U+2028 and U+2029 too, and \s or [^\S\n] takes those same signs, so each of them begins a new reading to the end of the run.
- Do: after ^ with the flag m name the spaces, as [ \t]*, never a class that holds a line's end; test such a pattern on a long run of each of the three signs, as modules/upkeep/gather.test.ts does.
