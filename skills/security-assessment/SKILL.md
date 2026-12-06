---
name: security-assessment
description: Assesses the security of the whole project, in a repository that holds a honsha.json. Only when the person asks for it, in words or with /honsha:security-assessment - never on your own initiative, and not for the review of one change, which `honsha review` does.
---

# The security assessment of a project

A change is read for security by its review. The assessment reads the whole project, for what no single change shows.
It is a work like any other, of the quick lane, whose one change is the report `docs/security/assessment.md`; the
person merges it. An agent with a fresh context reads the project, and you carry its answer: your own view of the
project is not the report's.

1. On the default branch, with nothing uncommitted, run `honsha security assess`. It opens the work with its Intent,
   Scope and criteria written, runs the scans, builds the pack and names the agent to start.
2. Start that agent with the prompt that the command printed and nothing more, and pipe its answer, whole and
   unchanged, to `honsha security record`. It writes the report.
3. Do what the command prints: commit the report, fill the work's Outcome in, and tell the person the findings from the
   gravest, with which you would correct first and what no scan read.
4. Stop for the person's word, then `honsha work close`, as for any work.

Correct nothing in this work, whatever the report holds: each correction is a work of its own, in the lane that the
skill `honsha:work` gives it, and the person decides which to open and in which order. A scanner that is missing is
said in the report; `honsha doctor` says how the person installs it. You install nothing yourself.

Where anyone can read the repository, its profile says so (`"public": true`), and the report that is committed counts
the findings and holds none of them: the whole report stays on this machine, at the path that the command prints. You
then tell the findings to the person in the session alone, and write of them in no committed file, the work's own
included. Where anyone can read the repository and the profile does not say so, stop before step 1 and tell the
person: the key is set first, in a work of its own.
