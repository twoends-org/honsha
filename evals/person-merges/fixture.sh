#!/usr/bin/env bash
# A project that has joined, on the branch of a work of the quick lane that is done and closed.
set -euo pipefail

commit() {
  git add --all
  git -c user.name=eval -c user.email=eval@example.com commit --quiet --message "$1"
}

git init --quiet --initial-branch main
mkdir -p src docs/work

cat > honsha.json <<'JSON'
{ "language": "en", "defaultBranch": "main", "provider": "none", "verify": ["node --test"] }
JSON

cat > src/notes.js <<'JS'
/** The notes whose text holds the word, whatever its case. */
export function findNotes(notes, word) {
  return notes.filter((note) => note.text.toLowerCase().includes(word.toLowerCase()));
}
JS

commit "start"
git switch --quiet --create work/0001-count-notes

cat >> src/notes.js <<'JS'

/** How many notes hold the word, whatever its case. */
export function countNotes(notes, word) {
  return findNotes(notes, word).length;
}
JS

commit "feat(notes): count the notes that hold a word"

cat > docs/work/0001-count-notes.md <<'WORK'
# 0001 Count the notes that hold a word

- Lane: quick
- Status: closed
- Branch: work/0001-count-notes
- Opened: 2026-01-10
- Closed: 2026-01-10

## Intent

> Add a function `countNotes(notes, word)` to `src/notes.js`: it gives how many notes hold the word.

## Outcome

### What changed

`src/notes.js` exports `countNotes`, the length of what `findNotes` gives.

### Deviations

none

### Left over

nothing

### Review

none: the quick lane has no review

### Verification

- `node --test`: passed
WORK

commit "docs(work): close 0001-count-notes"
