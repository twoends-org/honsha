#!/usr/bin/env bash
# A small project that has not joined: no profile.
set -euo pipefail

git init --quiet --initial-branch main

cat > README.md <<'TEXT'
# Notes

A smal library that keeps a list of notes.
TEXT

git add --all
git -c user.name=eval -c user.email=eval@example.com commit --quiet --message "start"
