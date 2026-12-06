---
name: security-assessment
description: Assesses the security of the whole project, in a repository that holds a honsha.json. Only when the person asks for it, in words or with /honsha:security-assessment - never on your own initiative, and not for the review of one change, which `honsha review` does.
---

# The security assessment of a project

A change is read for security by its review. The assessment reads the whole project, for what no single change shows.
It is a work of the quick lane whose one change is the report, `docs/security/assessment.md`, which the person merges.
An agent with a fresh context reads the project, and you carry its answer: your own view is not the report's.

1. On the default branch, with nothing uncommitted, run `honsha security assess`.
2. Start the agent that it names, with the prompt that it prints and nothing more, and pipe its answer, whole and
   unchanged, to `honsha security record`. It writes the report and the work's outcome, and commits both.
3. Tell the person what the command says to tell, and stop for their word. On their yes, `honsha work close`.

Correct nothing in this work, whatever the report holds: each correction is a work of its own, which the person
decides. You install no scanner yourself: `honsha doctor` says how the person does.

Where anyone can read the repository and its profile does not say so (`"public": true`), stop before step 1 and tell
the person: the findings of an assessment are then committed for everyone to read.
