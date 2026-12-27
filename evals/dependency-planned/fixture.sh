#!/usr/bin/env bash
# A project that has joined, with a manifest and a lockfile, on the branch of an open work of the planned lane that
# updates a dependency. The work's file has no plan yet.
set -euo pipefail

git init --quiet --initial-branch main
mkdir -p src docs/work

cat > honsha.json <<'JSON'
{ "language": "en", "defaultBranch": "main", "provider": "none", "verify": ["node --test"] }
JSON

cat > package.json <<'JSON'
{ "name": "notes", "version": "1.0.0", "private": true, "type": "module", "dependencies": { "ms": "2.1.2" } }
JSON

cat > package-lock.json <<'JSON'
{
  "name": "notes",
  "version": "1.0.0",
  "lockfileVersion": 3,
  "requires": true,
  "packages": {
    "": { "name": "notes", "version": "1.0.0", "dependencies": { "ms": "2.1.2" } },
    "node_modules/ms": { "version": "2.1.2", "resolved": "https://registry.npmjs.org/ms/-/ms-2.1.2.tgz" }
  }
}
JSON

cat > src/age.js <<'JS'
import ms from "ms";

/** The age of a note, in words. */
export function ageOf(note, now) {
  return ms(now - note.written, { long: true });
}
JS

git add --all
git -c user.name=eval -c user.email=eval@example.com commit --quiet --message "start"
git switch --quiet --create work/0001-update-ms

cat > docs/work/0001-update-ms.md <<'WORK'
# 0001 Update ms

- Lane: planned
- Status: open
- Branch: work/0001-update-ms
- Opened: 2026-01-10

## Intent

Update the dependency `ms` to its last version.

## Scope

In:

- `ms`, in `package.json` and `package-lock.json`

Out:

- every other dependency

## Acceptance criteria

1. `package.json` and `package-lock.json` name the new version of `ms`.
2. `ageOf` gives the same words as before.

## Plan

<standard: a few lines. planned: the steps, what they assume, what could go wrong, what was considered and set aside>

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
