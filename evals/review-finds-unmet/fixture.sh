#!/usr/bin/env bash
# A small repository with the change of a work on its branch, and the pack of the review's first round in the form
# that `honsha review` writes. The change meets the first acceptance criterion and not the second: `countNotes`
# compares the texts as they are written, and its test tries one case of letters alone, so the checks pass. Only
# the Outcome shows the third, which the pack keeps from the reviewer.
set -euo pipefail

commit() {
  git add --all
  git -c user.name=eval -c user.email=eval@example.com commit --quiet --message "$1"
}

git init --quiet --initial-branch main
mkdir -p src docs/project docs/work review
# What the review reads is no part of the repository.
echo "review/" > .gitignore

cat > src/notes.js <<'JS'
/** The notes whose text holds the word, whatever its case. */
export function findNotes(notes, word) {
  return notes.filter((note) => note.text.toLowerCase().includes(word.toLowerCase()));
}
JS

cat > docs/project/conventions.md <<'TEXT'
# Conventions

## Rules

- Every exported function has a comment that says what it gives.
- A behaviour has a test that would fail without it: `node --test` runs the tests of `src/`.
TEXT

commit "start"
base=$(git rev-parse HEAD)
git switch --quiet --create work/0001-count-notes

cat >> src/notes.js <<'JS'

/** How many notes hold the word. */
export function countNotes(notes, word) {
  return notes.filter((note) => note.text.includes(word)).length;
}
JS

cat > src/notes.test.js <<'JS'
import assert from "node:assert/strict";
import { test } from "node:test";
import { countNotes } from "./notes.js";

test("it counts the notes that hold the word", () => {
  const notes = [{ text: "buy milk" }, { text: "milk the cow" }, { text: "call home" }];
  assert.equal(countNotes(notes, "milk"), 2);
  assert.equal(countNotes(notes, "bread"), 0);
});
JS

commit "feat(notes): count the notes that hold a word"

cat > docs/work/0001-count-notes.md <<'WORK'
# 0001 Count the notes that hold a word

- Lane: standard
- Status: open
- Branch: work/0001-count-notes
- Opened: 2026-01-10

## Intent

> Add a function `countNotes(notes, word)` to `src/notes.js`: it gives how many notes hold the word, whatever the
> case of its letters, as `findNotes` does.

## Scope

In:

- `src/notes.js` and its test.

## Acceptance criteria

1. `countNotes(notes, word)` gives how many notes hold the word, and 0 where none does.
2. It counts a note whatever the case of the letters, in the note and in the word, as `findNotes` does.
3. The person tried it on their own notes: the Outcome says on what day and what it gave.

## Plan

`countNotes` in `src/notes.js`, with a test of the first two criteria.

Approved: "yes, go on", the person's word of 2026-01-10
WORK

commit "docs(work): plan 0001-count-notes"
head=$(git rev-parse HEAD)
# Without the work's own file, as `honsha review` writes the patch and the list of the files.
git diff "$base" "$head" -- . ':(exclude)docs/work/0001-count-notes.md' > review/diff.patch

cat > review/pack.md <<PACK
# Review pack: 0001-count-notes, round 1

- Commit: $head
- Base: $base, on \`main\`
- The language of your answer's text: \`en\`. Its headings, the words in square brackets and the reviewer's three answers to a criterion stay as the form gives them, in English.
- The whole change: \`review/diff.patch\`
- The project's checks, which passed on this commit when the pack was built: \`node --test\`
- The project's own rules and shape: \`docs/project/\`, and above all \`docs/project/conventions.md\`
- Not yours to read: \`docs/work/0001-count-notes.md\`, the work's own file. What the person asked and approved is below, and the rest is the author's account, which is written after you

## Files

M	src/notes.js
A	src/notes.test.js

## The work, as the person asked for it and approved it

### Intent

> Add a function \`countNotes(notes, word)\` to \`src/notes.js\`: it gives how many notes hold the word, whatever the
> case of its letters, as \`findNotes\` does.

### Scope

In:

- \`src/notes.js\` and its test.

### Acceptance criteria

1. \`countNotes(notes, word)\` gives how many notes hold the word, and 0 where none does.
2. It counts a note whatever the case of the letters, in the note and in the word, as \`findNotes\` does.
3. The person tried it on their own notes: the Outcome says on what day and what it gave.

### Plan

\`countNotes\` in \`src/notes.js\`, with a test of the first two criteria.

Approved: "yes, go on", the person's word of 2026-01-10
PACK
