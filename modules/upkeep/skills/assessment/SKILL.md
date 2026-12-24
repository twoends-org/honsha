---
name: assessment
description: Assesses the whole project, for its security, for the quality of its code against the plugin's practice, or for both, in a repository that holds a honsha.json. When the person asks for it, in words or with /honsha:assessment, and when `honsha work close` says that the project's first one comes next - never on your own initiative otherwise, and not for the review of one change, which `honsha review` does.
---

# The assessment of a project

This skill belongs to the module `upkeep`: where the session's start, or `honsha modules`, says that it is off in this
project, stop here.

A change is read by its review. An assessment reads the whole project, for what no single change shows: its security,
the quality of its code, or both. Its one change is the reports,
`docs/security/assessment.md` and `docs/quality/assessment.md`, which end as any small change of the project does. Agents with a fresh context
read the project, and a command writes what they answer: your own view is not a report's.

1. Run `honsha assess`, and do what it prints. Alone it assesses both, but one that the profile asks not to have, and it takes up an assessment under way as that one began; `honsha assess security` or
   `honsha assess quality` assesses the one that the person asked for, or that the session's start said is due.
2. When the agents have ended, run `honsha assess record`, do what it prints, and tell the person what it says to
   tell.

The command asks who can read the repository of a host that the plugin knows. On another it goes by the profile: where that says `"public": false` and anyone can read it, stop before step 1 and tell the person, since the findings of a
security assessment would be committed for everyone to read.
