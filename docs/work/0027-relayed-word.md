# 0027 Take the person's word relayed from another session

- Lane: planned
- Status: closed
- Branch: work/0027-relayed-word
- Backlog: 0073
- Opened: 2026-12-14
- Closed: 2026-12-15

## Intent

> Decided by the person on 2026-12-14, when they opened entry 0013: they want to talk to the hub's session alone, as
> they will once the hub runs on a server, and never to go into each project's session to approve. The hub's session
> passes the person's words to the session of a project with a reference to their message; the plugin, in that
> session, takes them as the person's word only after reading in the other session's transcript that a person wrote
> that message, after the check, and that it names the work. Every stop of the flow stays. The plugin stays neutral:
> it knows of another session of the machine, not of the hub. To be tried live too: how a message that the person
> writes from the server reaches the hub's session. Entry 0013 writes the dispatch in the hub once this is done.

On 2026-12-14 the person approved the lane and the recommended answers ("Yes, the recommendations"): the reference is
one line, `relayed-word <id> <path>`, that a new command, `honsha relay`, prints in the session where the person
wrote; the message names the work by its number in four digits, or by that of the backlog entry that it carries out;
the relay counts where the plugin reads the person's word (the close, and the stop after three failed rounds), and
for a plan's approval through the skill alone, unchecked by the plugin as one given in the session is; a transcript
that cannot be read leaves the message noted and read again, and a check that fails drops it and the close says
which; the live test runs on temporary repositories with a real yes of the person, before the pull request where
this branch's plugin can be loaded there, and after the merge otherwise; Remote Control is tried in it where it can be
today.

## Scope

In:

- `scripts/lib/transcript.ts`: reads, in a message's own line from another session, the reference that its body
  holds; reads in another session's transcript the line that a reference names; finds the person's latest message in
  a transcript for the command.
- `scripts/lib/sessions.ts`, new: which transcript each session of the project writes, as the hook of a message
  learns it, for `honsha relay`.
- `scripts/hook-prompt.ts`: records the session's transcript at each message, and notes the message as before.
- `scripts/lib/project.ts`: a noted message that relays the person's word is their word where the three checks pass;
  a refused one is dropped, and why is kept for the close.
- `scripts/commands/relay.ts`, new, and `scripts/cli.ts`: the command `honsha relay`.
- `scripts/commands/work.ts`: `honsha work close` says which check refused a relayed word.
- `scripts/lib/gate.ts`: the shell guard knows the new file of the sessions' transcripts by its name, and refuses a
  line that runs what records one by hand.
- `skills/work/SKILL.md`: how the word is relayed, and that a plan's approval may come so.
- The tests of these; the README, `docs/project/architecture.md`, `docs/project/data-model.md` and the description of
  `hooks/hooks.json` where the change makes them untrue; the evals, once for each case.

Out:

- The hub's dispatch, which uses the relay: the hub's own work, later.
- The plugin checking who approved a plan, in the session or relayed: the `Approved:` line stays the session's to
  write from the person's words.
- How the person's word is read from the session's own messages: a message of the person's in the session is their
  word as before, and the text of another session's message is never the word by itself.
- A transcript that is forged on purpose, as by a session that writes one: the guards stop the session's mistakes and
  are no boundary, as `docs/project/architecture.md` says.
- Sessions on two machines: the relay reads a transcript of the same machine.

## Acceptance criteria

1. `honsha relay`, run in a session of a project that has joined, prints the start of the person's latest message in
   that session's transcript (the latest line whose `origin.kind` is `human`) and the line `relayed-word <id> <path>`
   that names it, `<id>` being the line's `uuid` and `<path>` the transcript's. It takes nothing after it. Where the
   platform does not say which session it runs in, where no message of that session was heard in the project, or
   where its transcript holds no message of the person's, it prints nothing to relay and says why.
2. In another session's transcript, a message whose own line says that another session sent it (`origin.kind`
   `peer`, with `hostInjected` as the app's messages between sessions carry it, or `verifiedLocal` as those through
   the local channel between sessions do) and whose body holds that line is the person's word where the transcript
   that it names holds, at that `uuid`, a message that a person wrote (`origin.kind` `human`), after the moment that
   it answers, and that names the work: the work's number in four digits, or that of the backlog entry that the work
   carries out, as a number of its own. The moment is when `honsha work check` made the commit ready, for the close,
   and the last failed round of the review, for the rounds failed alone.
3. Such a word counts as a message of the person's in the session does: `honsha work close` closes on it, and it sets
   the rounds failed alone back to none.
4. Not the word: the same line in a subagent's report, or in a message of another session that has no line of its
   own; a reference whose message a person did not write, that came before the moment, or that does not name the
   work; a reference to a file that is not a session's transcript beside this session's. A reference whose transcript
   or line cannot be read stays noted and is read again at the next command.
5. Where a relayed word was refused, `honsha work close` closes nothing and says which check refused it.
6. The skill says how the person's word is relayed to a session and taken there, and that a plan's approval may come
   so, with the person's words as relayed written after `Approved:`.
7. The README, `docs/project/` and the description of the hooks say it; the evals pass once for each case.
8. A live test on temporary repositories: the person's real yes, written in one session and relayed with the line of
   `honsha relay`, closes a work in another; a yes that does not name the work, one written before the check, and the
   line in a subagent's report do not. Where this branch's plugin cannot be loaded there before the merge, the test
   is left over, to run after the merge and the install.
9. In the live test, where it can be done today, a yes written through Remote Control is recorded as the person's
   and relayed; otherwise it is left over.
10. `honsha verify` passes.

## Plan

Topics that bear on it: input from outside (the body of another session's message, written by a model, and a path
in it that the plugin reads: card of security, 1 to 5 and 17, 18); two processes that must agree (the other session
writes its transcript, the plugin reads it later; the moment of the check and that of the message are compared on one
clock); an interface that others call (a new command); absence as a case of its own (what cannot be read is not the
person's, and is read again). The rule of work 0006 holds: the word is never taken on a guess.

What changes from work 0006, and what stays: a message of another session is still not the person's word by what it
says; it can now carry a reference to a message of theirs, and only the other session's transcript, read by the
plugin, makes that message their word. Only `origin.kind` `human` says that a person wrote a message; a subagent's
report is never a relay.

Steps, each with its test written first and seen to fail:

1. `scripts/lib/transcript.ts`. `writtenBy` gives, beside who wrote a message, the reference that its own line holds
   where another session sent it: `origin.kind` `peer` with `hostInjected` or `verifiedLocal` true, and `origin.body`
   holding `relayed-word <id> <path>`, the first such line of the body. `relayedMessage(path, id)` reads another transcript,
   at most 256 MiB, for the line whose `uuid` is the id, and gives whether a person wrote it, its `timestamp` and its
   text, or nothing where the file or the line cannot be read. `latestOfPerson(path)` gives the last line whose
   `origin.kind` is `human`, with its `uuid`, `timestamp` and text. Tests on lines copied from this machine's
   transcripts, ids and words changed.
2. `scripts/lib/sessions.ts`: `recordSession(root, session, transcript)` writes the transcript's path in a file named
   by the session's id, in the plugin's folder that every worktree shares (`session-transcripts`), the newest twenty
   kept; `sessionTranscript(root, session)` reads it back, checked as an absolute path of a `.jsonl` file.
3. `scripts/hook-prompt.ts` records the session at each message, from `session_id` and `transcript_path` checked as
   it checks the others, and notes the message as before.
4. `scripts/lib/project.ts`: settling a note whose line relays a word checks the reference: the path, resolved, is a
   `.jsonl` file in a folder beside that of this session's transcript, as the platform keeps a machine's sessions;
   the message there is a person's, names the work (its number and the `Backlog` line of its file, read on the
   branch), and came after the moment: the time when the commit's waiting file was written, for the close, and when
   the count of failed rounds was last written, for those. A word that passes counts as a message of the person's;
   one that fails is dropped, and why is written in `relay-refused`, which a new wait and a close take away; one that
   cannot be read stays noted.
5. `scripts/commands/relay.ts` and its line in `scripts/cli.ts`: `honsha relay` reads `CLAUDE_CODE_SESSION_ID`,
   finds the session's transcript through `sessionTranscript`, and prints the start of the person's latest message,
   with no control sign, and the line to relay, the path with forward slashes.
6. `scripts/commands/work.ts`: where the close finds no word and a relayed one was refused, it says which check
   refused it and that the other session tells the person. `scripts/lib/gate.ts`: `session-transcripts` among the
   names of the word's files, and `recordSession` among what is not run by hand.
7. The skill: in its close, the person may answer in another session of the machine, which runs `honsha relay` there
   and puts its line in its message; the session runs `honsha work close` on it, which decides. In its plan, a
   relayed approval is written after `Approved:` with the person's words as relayed. The README, `docs/project/` and
   the description of the hooks. The evals, once for each case.
8. The live test: two temporary repositories that load this branch's plugin through their own settings, sessions
   started there, the person's real yes written in one; the negative cases; Remote Control where the person can.
   Where the plugin cannot be loaded so, this step is left over.

Assumed: the platform gives the hook of a message `session_id` and `transcript_path` (documented), and sets
`CLAUDE_CODE_SESSION_ID` in the shell of a session to the same id (seen in the app, 2.1.345; not documented: where it
is missing, `honsha relay` says so). A transcript line holds `uuid`, `timestamp`, `origin.kind`, and for another
session's message `origin.body` and `origin.hostInjected` or `origin.verifiedLocal`, and for a subagent's report
neither, as this machine's transcripts of 2.1.330 to 2.1.345 show; the person's messages written from a phone are
recorded as `human` as those of the desktop. Where the form changes,
no relayed message is taken for the person's, and the close says why.

What could go wrong:

- A relay that comes while the receiving session works has no line of its own in its transcript, and is not read: the
  close says that it waits, and the other session sends it again once this one is idle.
- `honsha relay` takes the person's latest message: run after another message of theirs, it names that one. It prints
  the message's start, so that the session sees which, and the checks refuse one that does not name the work.
- The other transcript is large (ten megabytes after a day): it is read once for each relayed note settled.
- The two moments come from one clock: the platform's time of the message and the file's time of the check, on the
  same machine.
- A "no" that names the work passes the checks: the plugin checks who wrote, and the session judges what they said,
  as with a message in the session today.

Considered and set aside:

- The message's `promptId` as the reference: in one session of this machine, many of the person's messages shared one
  `promptId`; a line's `uuid` is its own.
- The `from` of another session's message: it is the app's id of that session, not its transcript's.
- The plugin finding the other transcript in the platform's folders by an id: it would search every session's.
- `CLAUDE_ENV_FILE`, which a start hook can write the transcript's path to: documented, but it reaches only the Bash
  tool, and a session may run the command in PowerShell.
- The transcript's first line, which names the session that started this one: undocumented, and it would tie the
  relay to the session that started the work.
- The plugin checking the plan's approval: it checks none today, in the session or relayed; out of scope.

Approved: Yes, I approve. Criterion 2 changed after the live test, approved: Yes, accept it.

## Outcome

### What changed

The person's word can come from another session of the machine. `honsha relay`, run where they wrote, prints the
line `relayed-word <id> <path>` that names their latest message in that session's transcript; the hook of a message
now records, at every message, which transcript its session writes, which is how the command finds it. Where a
message of another session carries that line, the commands that settle the person's word read the transcript that it
names, beside this session's, and take the message there for their word only where a person wrote it, after the
moment that it answers (the check that made the commit ready, or the last round that failed alone), naming the work
by its number or by its backlog entry's. Such a word closes the work and sets the failed rounds back, as one written
in the session does. One that is refused is dropped, and the close says why; one whose message cannot be read yet
stays noted, and the close says that too. The skill, the README, `docs/project/` and the description of the hooks
say it. A lesson of the project says that the shell guard of the installed plugin refuses a line that names the
files of the word, and that such a file is changed and searched with the editing tools.

Tried live on two temporary repositories, each wiring in its `.claude/settings.json` the hook of a message of a copy of
this branch, with the installed plugin turned off there. The person wrote from a phone, through Remote Control, in a
session of one; it ran `honsha relay` and sent the line to a session of the other, whose work waited for the word.
A yes that did not name the work was refused, the close saying that the message named neither 0001 nor 0099; a yes
that named 0001 closed the work. Both messages are `human` in the transcript, with `clientPlatform` `ios`. With the
work reopened and checked again, the same line, sent this time by the session's name through the local channel
between sessions, was refused, the close saying that the person wrote the message before the check made the commit
ready.

### Deviations

- In the live test only the hook of a message was wired, through each repository's settings, and not the whole
  plugin: the sessions were briefed instead of reading the skill. The session where the person wrote was opened by
  them, as the app would start no more sessions from this one. The line in a subagent's report was not tried live:
  the tests cover it.
- The live test found that a session that sends its message by the other's name sends it through the local channel
  between sessions, which the transcript marks `verifiedLocal` and not `hostInjected`: such a relay was dropped
  without a word. With the person's yes, criterion 2 takes both marks, and a subagent's report, marked `handback`,
  neither.
- Round 1 found that a relayed word written after the last failed round but before the check set the rounds back and
  then said nothing at the close: it now sets the rounds back, closes nothing, and the close says that it came before
  the check. A relay whose message cannot be read yet is no longer counted as a message of this session that its
  transcript does not tell of: the close names it as a relay whose message is unread.

### Left over

- The evals did not run: `claude plugin eval` stopped at its first case because the command line of Claude Code is
  not logged in on this machine (criterion 7).

### Review

- Round 1, on 518cd35: reviewer fail (1 medium, 3 low); security-reviewer pass (1 low)
- Round 2, on 98e9b02: reviewer pass (1 low); security-reviewer pass (1 low)
- Round 3, on a79afa4: reviewer pass; security-reviewer pass (1 low)

What the last round left open, in the reviewers' words:

**security-reviewer**: what it left open is not written here, since anyone can read this repository (`public` in `honsha.json`). Its report is on the machine that made the review, in the plugin's folder inside git's own.

### Verification

- `pnpm check`: passed
- `mkdir -p coverage && node --test --experimental-test-coverage --test-reporter=dot --test-reporter-destination=stdout --test-reporter=lcov --test-reporter-destination=coverage/lcov.info`: passed
- gitleaks: no secret in the work's commits
- coverage: the tests run 100% of the 524 lines that the change adds and the coverage report counts, and the profile asks for 90%
- changed since the plan was approved, in commit db70a08: Acceptance criteria, Plan

Verified on commit a79afa4 by `honsha work check`, and closed on 2026-12-15 by `honsha work close`.
