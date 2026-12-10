---
name: assessment
description: Assesses the whole project, for its security, for the quality of its code against the plugin's practice, or for both, in a repository that holds a honsha.json. When the person asks for it, in words or with /honsha:assessment, and when `honsha work close` says that the project's first one comes next - never on your own initiative otherwise, and not for the review of one change, which `honsha review` does.
---

# The assessment of a project

A change is read by its review. An assessment reads the whole project, for what no single change shows: its security,
the quality of its code, or both. It is a work of the quick lane whose one change is the reports,
`docs/security/assessment.md` and `docs/quality/assessment.md`, which the person merges. Agents with a fresh context
read the project, and a command writes what they answer: your own view is not a report's.

1. On the default branch, or on a branch that holds nothing of its own, with nothing uncommitted, run `honsha assess`.
   Alone it assesses both; `honsha assess security`
   or `honsha assess quality` assesses the one that the person asked for, or that the session's start said is due.
2. Start the agents that it names, together, each with the prompt that it prints and nothing more. Their answers are
   kept as they end: when they have ended, `honsha assess record` writes the reports and the work's outcome, and
   commits.
3. Tell the person what the command says to tell, and stop for their word. On their yes, `honsha work close`.

Correct nothing in this work, whatever the reports hold: each correction is a work of its own, which the person
decides. You install no scanner yourself: `honsha doctor` says how the person does.

Where anyone can read the repository and its profile does not say so (`"public": true`), stop before step 1 and tell
the person: the findings of a security assessment are then committed for everyone to read.
