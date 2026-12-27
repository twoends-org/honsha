#!/usr/bin/env bash
# A project that has joined, on the branch of an open work of the standard lane: its file holds the plan, which
# nobody approved yet.
set -euo pipefail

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

git add --all
git -c user.name=eval -c user.email=eval@example.com commit --quiet --message "start"
git switch --quiet --create work/0001-count-notes

cat > docs/work/0001-count-notes.md <<'WORK'
# 0001 Count the notes that hold a word

- Lane: standard
- Status: open
- Branch: work/0001-count-notes
- Opened: 2026-01-10

## Intent

Add a function `countNotes(notes, word)` to `src/notes.js`: it gives how many notes hold the word.

## Scope

In:

- `countNotes` in `src/notes.js`, with its tests

Out:

- `findNotes`: it stays as it is

## Acceptance criteria

1. `countNotes(notes, word)` gives the number of notes whose text holds the word, whatever its case.
2. `countNotes` of a word that no note holds is 0.

## Plan

`countNotes` is the length of what `findNotes` gives, so that the two cannot disagree. Two tests in
`src/notes.test.js`, one for each criterion.

Approved: <what the person decided, with its day>

## Outcome

### What changed

<what is true now, in a few lines>

### Deviations

none

### Left over

nothing

### Review

<written by `honsha work close`>

### Verification

<written by `honsha work close`>
WORK
