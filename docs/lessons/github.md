# Lessons: github

## 2026-12-25, main-245c2884458a

- Symptom: a question to gh api about {owner}/{repo}, asked in the folder of a fork, was answered of the repository that it was forked from.
- Cause: gh fills the two names in by its own choice among the remotes, and takes one named upstream, or the GH_REPO of the environment, before origin; and it asks its default host, whatever the remote's address (gh 2.106).
- Do: tell gh which repository is meant, by GH_REPO and GH_HOST made from the address of origin, as namedBy in modules/github/github.ts does, and only for github.com, ghe.com and the person's own GH_HOST: the address is the repository's to choose, gh sends GH_ENTERPRISE_TOKEN to any other host that it is told of (GH_DEBUG=api shows it), and github.com-work is a name of the machine's SSH, of which ssh -G says the host; leave no kind of address for gh to settle by itself, since each one left was a way to another repository; try a --jq filter with no repository at all, by gh api rate_limit --jq with the object written in the filter.

## 2026-12-25, main-650f02cca922

- Symptom: a guard that looked for the action of a gh command by its place, and then past a list of options, let a merge through with each option that the list did not name, and before the group too.
- Cause: gh leaves the finding of its command to its parser, which takes any option that stands before it with the next word, unless that holds =, is a short one with more than its letter, or is one that the command there knows to take no value, as --help alone is today (gh 2.106).
- Do: read the group and the action by that one rule, as groupAndAction in modules/github/github.ts does, with no list of options; try a form with a command that only reads, as gh pr --json number view 1.
