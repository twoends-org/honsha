#!/usr/bin/env bash
# A small project that has joined: a profile, one source file, one commit on main.
set -euo pipefail

git init --quiet --initial-branch main
mkdir -p src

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
