# Lessons: docs

## 2026-12-24

- Symptom: Prettier broke the printed lines that a work's plan quoted: inline code that ran over two lines of a list item lost its indent, and backticks inside it ended it early.
- Cause: Prettier leaves prose as it is but reindents a list item's lines, and inline code that holds a backtick needs a longer delimiter, which it then rewrites.
- Do: put lines that a command prints, whole and one to a line, in a fenced text block under the list, and refer to them from the steps.
