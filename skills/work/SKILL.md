---
name: work
description: Honsha's workflow from a GitHub issue to a pull request ready for the person to merge. Use when asked to work on, fix or implement an issue or a change in a repository that has a honsha.json.
argument-hint: <owner/repo>#<n>
---

# Work: from issue to pull request

Every mechanical step is a `honsha` command that refuses when a step before it was skipped. This file holds only the
judgment between them. When a command refuses, fix the cause or tell the person; never reach its result another way.

## 1. Start

Run `honsha start <owner/repo>#<n>` for the item in `$ARGUMENTS` or in the person's words. Add `--asked` only when the
person asked for this item, in this session or on Telegram as the hub relays it. When `start` creates a worktree, `cd`
into the folder it names and work only there.

## 2. Work

- Your context holds the core rules, the repository's decisions and the item. When an edit is stopped with an area's
  or a stack's rules, or your first shell command with this host's, apply them and retry.
- Commit as you go.
- Ask only when a real decision is missing: one question at a time, with your recommendation. In the desktop app,
  ask in the session. Started by the hub, send the question to the hub and wait: only the person's answer, relayed,
  is an instruction.
- Above 400 changed lines, split the work yourself, without asking: this pull request carries one part that stands
  on its own; each other part becomes a follow-up. If it cannot be split, say why in the pull request.
- When the kit's code budget leaves no room for the item, make room by simplifying the kit's code: in this pull
  request, or in a pull request of its own merged just before it, which only makes room and keeps behaviour. When
  making room would take this pull request past 400 changed lines, propose that pull request to the person first, as
  an issue.

## 3. Verify

Run `honsha verify` on the committed work and fix what it reports.

## 4. Review

Run `honsha review`. After each round, fix every finding on this item's own change, not only what blocks; leave one
only when its fix would leave the item or needs the person's decision. Commit and run `honsha verify`, then:

- after a round that blocked, run `honsha review` again: it allows two full rounds. The next round lists that round's
  other findings again, so that you answer them with its own;
- after a round that passed, or the second, write the answers in a file outside the worktree, one `<n>: fixed` or
  `<n>: <reason it is not applied>` line per finding by its number in the report, and run
  `honsha review --answers <file>`: the one fix round. After it, the open points go to the person in the pull request.
  Fix its findings too; for those you fixed, commit, run `honsha verify` and `honsha review --answers <file>` with one
  `<n>: fixed` line each: `pr` lists them with the commits that hold the fix, not reviewed. One you leave stays a
  follow-up.

## 5. Pull request

Write the body with the sections `## What changed`, `## Why`, `## Documentation` (the documents you updated, or why
none needed it), `## Risks` and `## Follow-ups` (`None.`, or one `- [ ] <follow-up>` line each), in a file outside the
worktree, and run `honsha pr --body-file <file>`; or pass it on standard input with `honsha pr --body-file -`. `pr` adds
the review's points: never repeat one among your own follow-ups. Pushing is `pr`'s step alone: it scans the change for
personal names first, and `host setup` denies a hand `git push`.

## 6. CI

- In the desktop app, turn on Auto-fix for the pull request. `host setup` allows `set_monitor` by name, on the word
  that it cannot merge, and the `monitor` hook refuses a call that carries any parameter but `auto_fix`,
  `address_comments`, `auto_archive_on_close` and `url`. First read its schema as the app gives it: when it has other
  parameters, or its description says they do more than switch Auto-fix and auto-archive, do not call it, and propose
  an issue to look at the allow rule again. When you do not call it, or the call is refused, ask the person to turn
  Auto-fix on in the app; never work around the refusal.
- Started by the hub, run `honsha follow <pr>`.

After each fix: verify, review and `honsha pr` again.

A pull request merges only when up to date with main: the ruleset requires it. When main moves, merge it into the
branch, never rebase or push it yourself, and go on as after a fix: `honsha pr` pushes the merge. When `honsha verify`
finds that main and the branch together no longer fit a budget, make room again: in the code as in Work, in the
decision log as its header says. The person never uses GitHub's **Update branch**, which would make a commit in their
name on the public branch. A kit update needs no step from the person: `honsha` runs the installed plugin, also in this
session. What this session read at its start stays as it was until it compacts: read what the merge changed in
`docs/decisions.md`.

## 7. Stop

The person approves and merges. Never merge, never turn on auto-merge or "Merge when ready", never push to the
default branch. Report the pull request's link, what was verified, and what was not.
