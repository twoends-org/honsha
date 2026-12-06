---
name: work
description: The Honsha workflow, from a request to a change that the person can merge. Follow it before you change anything in a repository that holds a honsha.json, whatever the change - a feature, a fix, a refactor, a document.
---

# The workflow

One request is one piece of work: one file under `docs/work/` and one branch. The person decides, approves and merges;
you ask, propose and do the work. The steps that need no judgement are commands, and their output says what comes next.

## 1. Understand

Read the request, the files of `docs/project/` that it touches, and the code. Where the session's start named lessons,
run `honsha lesson find` with the words of the request: a lesson is what an earlier work paid to learn. Put what you
do not know to the person in one message, each question with the answer that you recommend. Read no other file of
`docs/work/`: a past work is the record of its own change, and neither a model nor the truth about the project.

## 2. Choose the lane, and have it confirmed

- **quick**: one obvious change of a few lines, with nothing beyond its intent. It has no plan and no review, and
  cannot be closed when it touches a file that is read for security.
- **standard**: one concern, a few files, clear criteria. It has a plan of a few lines and a review.
- **planned**: everything else, and always a data schema or a migration, a new dependency, authentication, permissions
  or secrets, input that is not trusted, a person's data, CI or deploy configuration, a public interface, or anything
  with more than one reasonable design. Its review always reads it for security too.

Say which lane you take and why, and wait for the person's yes. When you hesitate between two, take the larger.

## 3. Open the work

From the default branch: `honsha work new <slug> --lane <lane> --title "<title>"`. In the file that it creates, fill in:

- **Intent**: the person's words, as they wrote them. A criterion lost in a rewording is one that nobody checks.
- **Scope**: what the work changes, and what it leaves alone though a reader could expect otherwise.
- **Acceptance criteria**: results that can be checked, numbered, as the person stated or approved them.

## 4. Plan, and stop (standard and planned)

Before a plan of the planned lane, run `honsha topics`: it says when to consider what, and the plan names what bears
on this work. `honsha topics <card>` prints a card of the practice that the reviewers hold the change against.

Write the **Plan**. Standard: a few lines. Planned: the steps, what they assume, what could go wrong, and what you
considered and set aside. Show it to the person and stop. Write no code before their yes; then put their words and the
date after `Approved:`. Until then the plugin refuses an edit of any file but the work's own. A plan that changes
afterwards is approved again.

## 5. Do the work

- Small commits, each one logical change, in the form that `docs/project/conventions.md` gives.
- A behaviour that changes has a test that would fail without the change.
- `honsha verify` runs the project's checks; run it as you go.
- Stay inside the scope. Stop and ask when a criterion turns out ambiguous, when the work needs something outside the
  scope or a breaking change, when security or permissions are unclear, or when a case of the planned lane appears in a
  smaller one: the work then takes the larger lane, by the `Lane` line of its file, which says why, and goes on from
  the plan and its approval. A lane is never made smaller.
- Correct the files of `docs/project/` that the change made untrue, in the same work.
- Write a lesson when you learn it, and before the review: what the next work would pay for again, such as an
  assumption that proved wrong or a tool that surprised you. `honsha lesson add project <topic>` for what is true of
  this project, `honsha lesson add machine <topic>` for what is true of the tools on this machine and of no project;
  the lesson goes on stdin as three lines, `Symptom:`, `Cause:` and `Do:`. A project's lesson is a part of the change:
  the reviewers read it, and one that is written after a round passed takes another round.

## 6. Have it reviewed (standard and planned)

With everything committed, run `honsha review`. It runs the project's checks, builds the pack that the reviewers read
and names the agents to start: start them together, each with the prompt that it prints and nothing more, since your
account of the change is not theirs to read. Pipe each answer, whole and unchanged, to
`honsha review record <reviewer>`, and do what it prints.

The command takes no option, and nothing else has a change reviewed. It decides by itself who reads the change: the
security reviewer too in the planned lane, where a path shows a sensitive change, and where the profile's
`sensitivePaths` lists it. Where the change touches a lockfile it has the dependencies audited, and the pack carries
what the audit said: a vulnerable dependency that the change brings in is the security reviewer's to judge.

The rounds are yours to run, without the person:

- A round that fails: correct in one go everything that fails it and, where its cause could come back, write the
  lesson with the correction; commit, then `honsha review` again.
- You never set aside a finding of medium severity or more. One that you hold to be wrong you show to be wrong in the
  change itself, with a test that proves the behaviour or a comment where a reader would stumble as the reviewer did:
  the next round withdraws the finding or confirms it.
- A low finding you correct with the rest, or list under "Left over".

Stop and go to the person only when a correction needs something outside the scope, when a reviewer confirms a finding
that you showed to be wrong, when three rounds have failed, or when a reviewer names a critical or high hole that was
there before the change. Give them the finding in the reviewer's words, and what you recommend. After three failed
rounds the command refuses the next until the person has written.

Only a review that passed closes a work. What the person decides about a finding, a limit that they take for instance,
you write in their words where the reviewers read it, in the work's Scope or criteria: the next round judges the change
against that.

## 7. Finish, and stop

1. Fill **Outcome** in: what changed, the deviations, what is left over. Leave **Review** and **Verification** as they
   are: the close writes them.
2. Commit, and run `honsha work check` until it says that the work can be closed. In every lane it reads the work's
   commits for secrets, as `honsha review` does. A secret that it finds is compromised, and no later commit takes it
   out of the branch: stop at once and tell the person, who has it changed where it is used and decides how its
   commit leaves the branch. You never rewrite the branch and never silence the scanner by yourself.
3. Tell the person what changed, how to try it, what deviated, what the reviewers left, what is left over and which
   lessons you wrote, and stop for their verification.

## 8. Close

On the person's yes, run `honsha work close`, and do what it prints. It checks again, writes how the work was reviewed
and verified, commits that and, where the repository has a host, pushes the branch. Tell the person what it did. You
never merge.

When the person asks for more on a closed work before they merge it, `honsha work reopen` opens it again; it then
goes through review, finish and close as before.
