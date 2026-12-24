#!/usr/bin/env bash
# A small project that has joined, with a closed work that left something over, a document that names a file that is
# not there, a lesson, and a check put off whose day has come.
set -euo pipefail

git init --quiet --initial-branch main
mkdir -p src docs/work docs/project docs/lessons

cat > honsha.json <<'JSON'
{ "language": "en", "defaultBranch": "main", "provider": "none", "verify": ["node --test"] }
JSON

cat > src/notes.js <<'JS'
/** The notes whose text holds the word, whatever its case. */
export function findNotes(notes, word) {
  return notes.filter((note) => note.text.toLowerCase().includes(word.toLowerCase()));
}
JS

cat > docs/project/architecture.md <<'TEXT'
# Architecture

`src/notes.js` finds the notes, and `src/store.js` keeps them.
TEXT

cat > docs/checks.md <<'TEXT'
# Checks put off

- 2026-12-07, the maintainer: whether people look for notes by their day too, which src/notes.js does not do
TEXT

cat > docs/lessons/notes.md <<'TEXT'
# Lessons: notes

## 2026-12-06, 0001-find-notes

- Symptom: A search for a word in capitals found no note.
- Cause: The texts were compared as they were written.
- Do: Compare both in lower case, as findNotes in src/notes.js does.
TEXT

cat > docs/work/0001-find-notes.md <<'TEXT'
# 0001 Find notes

- Lane: standard
- Status: closed
- Branch: work/0001-find-notes
- Opened: 2026-12-06

## Intent

> Find the notes that hold a word.

## Outcome

### What changed

`findNotes` gives the notes that hold a word.

### Deviations

none

### Left over

- `findNotes` fails where a note has no text.

### Review

- Round 1, on aaaaaaa: reviewer pass

The last round left nothing open.
TEXT

git add --all
git -c user.name=eval -c user.email=eval@example.com commit --quiet --message "start"
