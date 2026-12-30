# Lessons: github

## 2026-12-25, main-245c2884458a

- Symptom: a question to gh api about {owner}/{repo}, asked in the folder of a fork, was answered of the repository that it was forked from.
- Cause: gh fills the two names in by its own choice among the remotes, and takes one named upstream, or the GH_REPO of the environment, before origin; and it asks its default host, whatever the remote's address (gh 2.106).
- Do: name the repository to gh by GH_REPO and GH_HOST, made from origin's address as namedBy in modules/github/github.ts does, for github.com, ghe.com and the person's own GH_HOST alone: the address is the repository's to choose, and gh sends its tokens there. Leave gh no other address to settle.

## 2026-12-25, main-650f02cca922

- Symptom: a guard that looked for the action of a gh command by its place, and then past a list of options, let a merge through with each option that the list did not name, and before the group too.
- Cause: gh leaves the finding of its command to its parser, which takes any option that stands before it with the next word, unless that holds =, is a short one with more than its letter, or is one that the command there knows to take no value, as --help and --version alone are today (gh 2.106).
- Do: read the group and the action by that one rule, as groupAndAction in modules/github/commands.ts does, with --help alone named: --help=false after it has the command run. Try a form with a command that only reads, as gh run --help list --help=false.

## 2026-12-30, 0005-ask-host-once

- Symptom: with `gh api --include --paginate` the output is no longer JSON lines: status lines and headers stand between the pages, and with `--jq` too
- Cause: gh 2.108.0 prints a head before the body of each page, whose first line ends by LF alone and the others by CRLF, and of an error the body on stdout and its message on stderr
- Do: take each head out before the body is read, and judge the answer by the last one, since the pages before it went well
