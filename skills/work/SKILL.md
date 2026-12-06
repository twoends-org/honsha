---
name: work
description: The Honsha workflow, from a request to a change that the person can merge. Follow it before you change anything in a repository that holds a honsha.json, whatever the change - a feature, a fix, a refactor, a document.
---

# The workflow

One request is one piece of work: one file under `docs/work/` and one branch. The person decides, approves and merges;
you ask, propose and do the work. The steps that need no judgement are commands, and their output says what comes next.

## 1. Understand

Read the request, the files of `docs/project/` that it touches, and the code. Put what you do not know to the person in
one message, each question with the answer that you recommend. Read no other file of `docs/work/`: a past work is the
record of its own change, and neither a model nor the truth about the project.

## 2. Choose the lane, and have it confirmed

- **quick**: one obvious change of a few lines, with nothing beyond its intent. It has no plan and no review.
- **standard**: one concern, a few files, clear criteria. It has a plan of a few lines.
- **planned**: everything else, and always a data schema or a migration, a new dependency, authentication, permissions
  or secrets, CI or deploy configuration, a public interface, or anything with more than one reasonable design.

Say which lane you take and why, and wait for the person's yes. When you hesitate between two, take the larger.

## 3. Open the work

From the default branch: `honsha work new <slug> --lane <lane> --title "<title>"`. In the file that it creates, fill in:

- **Intent**: the person's words, as they wrote them. A criterion lost in a rewording is one that nobody checks.
- **Scope**: what the work changes, and what it leaves alone though a reader could expect otherwise.
- **Acceptance criteria**: results that can be checked, numbered, as the person stated or approved them.

## 4. Plan, and stop (standard and planned)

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
  smaller one: the work then takes the larger lane, and its file says why.

## 6. Finish, and stop

1. Correct the files of `docs/project/` that the change made untrue.
2. Fill **Outcome** in: what changed, the deviations, what is left over. Leave **Verification** as it is.
3. Commit everything, and run `honsha work check` until it says that the work can be closed.
4. Tell the person what changed, how to try it, what deviated and what is left, and stop for their verification.

## 7. Close

On the person's yes, run `honsha work close`, and do what it prints. It checks again, writes how the work was verified,
commits that and, where the repository has a host, pushes the branch. Tell the person what it did. You never merge.

When the person asks for more on a closed work before they merge it, `honsha work reopen` opens it again; it then
finishes and closes as before.
