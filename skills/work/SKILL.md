---
name: work
description: The Honsha workflow, from a request to a change that the person can merge. Follow it before you change anything in a repository that holds a honsha.json, whatever the change - a feature, a fix, a refactor, a document.
---

# The workflow

One request is one piece of work: one file under `docs/work/` and one branch. The person decides, approves and merges;
you ask, propose and do the work. The steps that need no judgement are commands, and their output says what comes next.

## 1. Understand

Read the request, the files of `docs/project/` that it touches, and the code. Put what you do not know to the person
in one message, each question with the answer that you recommend.

Do not open other files of `docs/work/` to see how a work is written: the file that `honsha work new` creates gives the
form, and its notes say what goes in each part. A past work is the record of its own change: read one only for why a
choice that this work touches was made, and take the code and `docs/project/` as the truth about the project.

## 2. Choose the lane, and have it confirmed

- **quick**: one obvious change of a few lines, with nothing beyond its intent. It has no plan and no review, and
  cannot be closed when it touches a file that is read for security.
- **standard**: one concern, a few files, clear criteria. It has a plan of a few lines and a review.
- **planned**: everything else, and always a data schema or a migration, a new dependency, authentication, permissions
  or secrets, input that is not trusted, a person's data, CI or deploy configuration, a public interface, or anything
  with more than one reasonable design. Its review always reads it for security too.

Say which lane you take and why, and wait for the person's yes. When you hesitate between two, take the larger.

## 3. Open the work

From the default branch, or from a branch that holds nothing of its own, as a new worktree's:
`honsha work new <slug> --lane <lane> --title "<title>"`. It prints the lessons that hold a
word of the work's name: a lesson is what an earlier work paid to learn, so read them before you go on. A work that
carries out an entry of the hub's backlog names it, `--backlog <number>`: the line is the work's trace of the entry,
since the hub reads no work. In the file that it creates, fill in:

- **Intent**: the person's words, as they wrote them. A criterion lost in a rewording is one that nobody checks.
- **Scope**: what the work changes, and what it leaves alone though a reader could expect otherwise.
- **Acceptance criteria**: results that can be checked, numbered, as the person stated or approved them.

The quick lane's file holds the Intent alone, and no Scope, criteria or Plan.

## 4. Plan, and stop (standard and planned)

Before a plan of the planned lane, run `honsha topics`: it says when to consider what, and the plan names what bears
on this work. `honsha topics <card>` prints a card of the practice that the reviewers hold the change against.

Write the **Plan**. Standard: a few lines. Planned: the steps, what they assume, what could go wrong, and what you
considered and set aside. Show it to the person and stop. Write no code before their yes; then put their words after
`Approved:`. Until then the plugin refuses an edit of any file but the work's own. A plan that changes afterwards is
approved again. Their yes may come from another session of the machine, with the line of a relay (section 8): put
their words after `Approved:` as it relays them.

## 5. Do the work

- Small commits, each one logical change, in the form that `docs/project/conventions.md` gives.
- A behaviour that changes has a test that would fail without the change. Write the test first and see it fail, for the
  reason that the change is to remove: a test that nobody saw fail may check nothing.
- `honsha verify` runs the project's checks; run it as you go.
- Stay inside the scope. Stop and ask when a criterion turns out ambiguous, when the work needs something outside the
  scope or a breaking change, when security or permissions are unclear, or when a case of the planned lane appears in a
  smaller one: the work then takes the larger lane. `honsha work lane <lane>` raises it, and gives a quick work the
  sections that its file lacks: say why under Deviations, and go on from the plan and its approval. A lane is never
  made smaller.
- Correct the files of `docs/project/` that the change made untrue, in the same work.
- When the default branch moved under the work, as when the person merged another work first, `honsha work update`
  brings it in: it merges, mends the conflicts of lessons, and names every other, which you resolve so that each file
  holds what both sides mean. A closed work is opened again first, as section 8 says. The work's base has then
  moved, and its review runs again.
- Write a lesson when you learn it, and before the review: what the next work would pay for again, such as an
  assumption that proved wrong or a tool that surprised you. `honsha lesson add project <topic>` for what is true of
  this project, `honsha lesson add machine <topic>` for what is true of the tools on this machine and of no project;
  the lesson goes on stdin as three lines, `Symptom:`, `Cause:` and `Do:`. A project's lesson is a part of the change:
  the reviewers read it, and one that is written after a round passed takes another round. In the repository of the
  machine's hub, and there alone, `honsha lesson add hub <topic>` writes what holds for more projects than one, and it
  is a part of the change as a project's is.

## 6. Have it reviewed (standard and planned)

With everything committed, run `honsha review`, and do what it prints: it names the agents to start, each with one
line as its prompt. Your account of the change is not theirs to read, and a prompt that holds more is refused. Their
answers are kept as they end: you carry none, and `honsha review record` records them. The command decides by itself
who reads the change, and takes no option.

The rounds are yours to run, without the person, as the command says after each. You never set aside a finding of
medium severity or more. Go to the person only when a correction needs something outside the scope, when a reviewer
confirms a finding that you showed to be wrong, or when the command says to. A correction that needs the Scope
rewritten to fit it is outside the scope, whatever the reviewer says of it: stop before you rewrite it. Give the
person the finding in the reviewer's words, and what you recommend. What they decide about it, a limit that they take
for instance, you write in their words in the work's Scope or criteria: the next round judges the change against that.
Where the command says that anyone can read the repository, what the security reviewer found is not written there:
name the finding by its round and its number, as the command says.

Where the work changes the project's dependencies, the command reads them for known vulnerabilities, and so does
the check before the close. One that the work brings in stops both: take the version that corrects it, and where
none does, or the work cannot take it, stop and ask the person, who alone can take the vulnerability. The command
says where their words go; you never write them there before their yes.

## 7. Finish, and stop

1. Fill **Outcome** in: what changed, and, where there is any, what deviated and what is left over, in place of
   "none" and "nothing". The close writes **Review** and **Verification**. What is left over stays in the work's
   file, and becomes an entry of the hub's backlog only where an ordinary use meets it, or where the person asks for
   it.
2. Commit, and run `honsha work check` until it says that the work can be closed. Where it finds a secret in the
   work's commits, stop at once and tell the person: you never rewrite the branch and never silence the scanner by
   yourself.
3. Tell the person what changed and how to try it, and what they would not expect: a deviation, a finding that the
   reviewers left open, something left over. Where the check names lessons that the work wrote, show them, and say
   of them what the check asks. Stop for their verification.

## 8. Close

On the person's yes, run `honsha work close`, and do what it prints. It runs only on a message of theirs that came
after the check passed on this commit: a yes that they gave earlier, or to something else, closes nothing. It
examines the work again, takes what the check verified on that commit, writes how the work was reviewed and verified,
commits that and, where the repository has a host, pushes the branch. Tell the person what it did. You never merge.

The person may answer in another session of the machine instead, which relays their word to this one: their message
there names the work, by its number or by that of the backlog entry that it carries out; that session runs
`honsha relay` after it, and puts the last line that the command prints, as it is, in its message to this one, beside
their words. On such a message, run `honsha work close`: it takes their message for their word only where that
session's transcript says that a person wrote it, after the check, naming the work, and else says why not, which you
tell that session. A relay answers `honsha review` too, where it waits for the person after rounds that failed.

When the person asks for more on a closed work before they merge it, `honsha work reopen` opens it again; it then
goes through review, finish and close as before.
