# Lessons: github

## 2026-12-25, main-245c2884458a

- Symptom: a question to gh api about {owner}/{repo}, asked in the folder of a fork, was answered of the repository that it was forked from.
- Cause: gh fills the two names in by its own choice among the remotes, and takes one named upstream, or the GH_REPO of the environment, before origin; and it asks its default host, whatever the remote's address (gh 2.106).
- Do: tell gh which repository is meant, by GH_REPO and GH_HOST made from the address of origin, as namedBy in modules/github/github.ts does, and only for github.com, ghe.com and the person's own GH_HOST: the address is the repository's to choose, gh sends GH_ENTERPRISE_TOKEN to any other host that it is told of (GH_DEBUG=api shows it), and github.com-work is a name of the machine's SSH, of which ssh -G says the host; leave no kind of address for gh to settle by itself, since each one left was a way to another repository; try a --jq filter with no repository at all, by gh api rate_limit --jq with the object written in the filter.
