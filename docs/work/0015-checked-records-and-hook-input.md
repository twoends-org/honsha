# 0015 Say a broken record by its file and its way out, and have the guards refuse an input they cannot read

- Lane: planned
- Status: closed
- Branch: work/0015-checked-records-and-hook-input
- Backlog: 0044
- Opened: 2026-12-12
- Closed: 2026-12-13

## Intent

> Go on with the next entries of the backlog: close as many as possible, as fast as possible, in parallel too. This
> work carries out two of them.
>
> Entry 0044: "Low finding of the quality assessment of 2026-12-11: the meta.json of a review round and of an
> assessment are read with a bare JSON.parse and a cast; a file cut short makes every later review, check or
> assessment fail with a SyntaxError that names neither the file nor what to do. One checked reader that names the
> file and the command that writes it again."
>
> Entry 0059: "Left over by the work 0010-json-error-without-text on 2026-12-12: a few JSON.parse calls still let
> Node's own error through, which quotes a piece of the text: the meta.json of a review round and of an assessment,
> the hooks' input from the platform, and OSV-Scanner's report in readHoles. None is a file that a person writes."

## Scope

In:

- `readRecord(file, again, isRecord)` in `scripts/lib/json.ts` reads a record that the plugin writes for itself in
  git's folder. It reads first through `parseObject`, so the error gives the file's path and where it breaks and none
  of its text. It then checks with `isRecord` the fields that the code reads. Either error ends with `again`, the way
  out.
- `readRounds` in `scripts/commands/review.ts` reads a round's `meta.json` through it, with `isRoundRecord` beside
  `Round` in `scripts/lib/review.ts`. It checks four fields: `round` is the number of its folder; `head` is a whole
  commit id (`^[0-9a-f]{40,}$`); `reviewers` is a list of the plugin's reviewers that is not empty; `asked` is a text,
  or absent as in older rounds. Its error reads: "<path>/round-2/meta.json is not JSON: it breaks at line 3, column 1.
  It is the record of round 2 of the review: once its folder, <path>/round-2, is taken away, `honsha review` builds
  the round again, and the reports recorded in it go with the folder. Stop and tell the person, whose decision it is."
- `readMeta` in `scripts/commands/assess.ts` reads an assessment's `meta.json` the same way. It checks four fields:
  `work` is the name of the work whose folder holds it; `head` is a commit id; `kinds` is a list of kinds that is not
  empty; `scans` is a list of scans whose `what`, `scanner`, `state` and `detail` are texts and whose `log` is a text
  or null. Its way out: take the file away and run `honsha assess` again with the kinds that it was run with. That
  command writes the file anew. The reports already recorded and the answers kept are files beside it, and they stay.
- `readHoles` in `scripts/lib/vulnerabilities.ts` reads OSV-Scanner's report through `parseObject`, named by its path.
  Its three callers give the path: `scripts/commands/scans.ts` twice and `assess.ts` once.
- `readInput()` in `scripts/lib/hook.ts` reads what the platform gives a hook on stdin. It gives one JSON object, or
  null for anything else: no input, no JSON, a list, `null`, or a read that fails. It never gives the parser's error.
  `unreadRefusal(cannot, folders)` in the same file gives a guard's refusal where one of `folders` is in a project
  that has joined, and null elsewhere. `folders` is the hook's own folder unless the hook gives more.
- Every hook reads its input through `readInput`. On an input that it cannot read:
  - The edit gate, `scripts/hook-edit.ts`, ends with 2 in a project. The session reads "honsha: the platform gave this
    hook an input that is no JSON object, so it cannot say whether this edit is inside a piece of work, and refuses
    it. Tell the person: the plugin cannot read what this version of Claude Code gives its hooks."
  - The shell guard, `scripts/hook-shell.ts`, does the same, with "read this command".
  - The agent hook, `scripts/hook-agent.ts`, does the same, with "say which agent starts or with what prompt".
  - The schedule hook, `scripts/hook-schedule.ts`, does the same, with "write down the text that you schedule". It
    refuses where its own folder or the one the session started in (`CLAUDE_PROJECT_DIR`) is in a project.
  - The hook of an agent's answer, `scripts/hook-agent-stop.ts`, ends with 1 in a project. The person reads "honsha:
    the hook of an agent's answer failed: the platform gave it an input that is no JSON object, so no answer is
    kept". `honsha review record` and `honsha assess record` then say that no answer is kept. Code 2 would hold the
    agent back, or refuse its hand-back, on every try.
  - The prompt hook, `scripts/hook-prompt.ts`, ends with 0 and prints nothing: it never refuses a message. It notes
    the message as one that cannot be read, as it does today for an input with no id. Where the person's word is
    awaited, that message does not count, and `honsha work close` says that the plugin cannot read who wrote it.
  - The start hook, `scripts/hook-start.ts`, behaves as today: it gives the context of the hook's folder.
  - Outside a project, each of these hooks ends with 0 and says nothing.
- Also changed: the header comments of `scripts/lib/json.ts`, `scripts/lib/hook.ts` and each hook;
  `docs/project/conventions.md` (Validation) and `docs/project/data-model.md` (Review round); one sentence of the
  README; a lesson, `docs/lessons/hooks.md`: a hook that a test starts without a folder runs in this repository.

Out (left alone):

- The `JSON.parse` calls that already drop the parser's error, each for its reason: `defaultBranchOf` in
  `scripts/lib/profile.ts` (the guards stand on the default's branch, and `parseProfile` reads through `parseObject`
  already); `settledOf` in `scripts/lib/project.ts` (a note cut short is a message whose writer is not known, never
  the person's); `readGitleaks` and `readOsv` in `scripts/lib/scan.ts` (a report that is no JSON is said in the
  plugin's words, and a dependency scan that failed blocks); `writtenBy` in `scripts/lib/transcript.ts` (a line of the
  platform's transcript that is no JSON is skipped and never taken for the person's); `scripts/start.mjs` (it can
  import nothing of the plugin's, and it reads an input that it cannot read as outside a project).
- An input that is a JSON object and lacks what a guard judges (no file, no command, no agent), which goes on as
  today.
- An error of a guard's own, such as a git that fails or a `levels.json` that is wrong, which still lets the call go
  on with code 1, as `endHook` says.
- How `meta.json` is written; the description in `hooks/hooks.json`; the key names that `parseLevels` and `parseHub`
  repeat, which another work corrects.

## Acceptance criteria

1. A review round whose `meta.json` is cut short makes `honsha review`, `honsha review record` and `honsha work check`
   stop. The error starts with the file's path with forward slashes, then `is not JSON` and where it breaks. It names
   the round, its folder and `honsha review`, and says that the decision is the person's. It holds no word of the
   file's text.
2. A round's `meta.json` that is JSON but not as the plugin writes it stops the same commands, and the error says so.
   The cases are a reviewer `../x`, a head `--output=x`, and a `round` that is not its folder's number. A record
   without `asked` is read as before.
3. Once the round's folder is taken away, `honsha review` builds the round again, with its `meta.json`.
4. An assessment whose `meta.json` is cut short, or names a kind that does not exist or another work, makes
   `honsha assess` and `honsha assess record` stop. The error starts with the file's path, names `honsha assess`, and
   holds no word of the file's text. Once the file is taken away, `honsha assess` writes it again, and a kind recorded before
   stays recorded.
5. For a round or an assessment whose record cannot be read, the hook of an agent's answer ends with 1 and
   `honsha: the hook of an agent's answer failed: ` followed by that error. It keeps nothing.
6. `readHoles`, given a report that is no JSON, throws `<path> is not JSON`, with where it breaks and none of the text.
7. With the inputs `not json`, an empty input, `[]`, `null`, and an instruction cut short, in the folder of a project
   that has joined: the edit, shell, agent and schedule hooks end with 2, and the message opens with
   `honsha: the platform gave this hook an input that is no JSON object, so it cannot` and holds
   `and refuses it. Tell the person:`; the schedule hook refuses also where only `CLAUDE_PROJECT_DIR` is in a project;
   the hook of an agent's answer ends with 1, as Scope says; the prompt hook ends with 0 and prints nothing, and where a commit waits for the
   person's word, it leaves one message that cannot be read (`unreadMessages` gives 1); none of them repeats a word of
   the input.
8. In a folder outside a project, each of these hooks ends with 0 and prints nothing. The start hook's tests pass
   unchanged.
9. `git grep -n "JSON.parse" -- scripts ':!*.test.ts'` shows it only in `parseObject`, in `readInput`, and in the six
   places under Left alone. None of them builds an error from the parser's message.
10. `docs/project/conventions.md`, `docs/project/data-model.md` and the README say it. `honsha verify` passes. The
    evals have run once.

## Plan

1. Tests first. They fail today for three reasons: Node's `SyntaxError` names no file and quotes the text; the casts
   let a wrong field reach a path and git; and the hooks end with 1 on an input that they cannot read. The tests are in
   `scripts/lib/json.test.ts` (`readRecord` on a file it reads, one cut short, JSON that is no object, and one refused
   by `isRecord`; each error holds the path and `again`, and no word of the text); `scripts/commands/review.test.ts`
   (criteria 1 to 3); `scripts/commands/work.test.ts` (`workCheck` for criterion 1); `scripts/commands/assess.test.ts`
   (criterion 4); `scripts/lib/vulnerabilities.test.ts` (criterion 6); `scripts/hook-edit.test.ts`,
   `scripts/hook-agent.test.ts` and `scripts/hook-agent-stop.test.ts` (criteria 5, 7 and 8);
   `scripts/hook-shell.test.ts` (its test "an input that it cannot read lets the command go on" becomes the refusal);
   `scripts/hook-prompt.test.ts` (its two tests of `not json` become criteria 7 and 8). Every test of an input that
   cannot be read gives the hook a folder of its own: a hook started without one runs in this repository, a project
   that has joined.
2. `readRecord` in `scripts/lib/json.ts`; `readInput` and `unreadRefusal` in `scripts/lib/hook.ts`.
3. `isRoundRecord` and `readRounds`; the check of `Meta` and `readMeta`; `readHoles(report, file)` and its callers.
4. Each hook as Scope says, with its header comment.
5. The documents: conventions.md (the plugin's own records in git's folder go through `readRecord`; OSV-Scanner's
   report through `parseObject`; what the platform gives a hook through `readInput`, each field checked in the hook
   that reads it; a guard refuses, in a project, an input that it cannot read); data-model.md (a round whose record
   cannot be read stops every command that reads the rounds; its folder goes only on the person's word, and
   `honsha review` then builds the round again); the README at the shell guard; the lesson.
6. `honsha verify`, then the evals once (`pnpm evals --runs 1 --ablation none`): four hooks and two commands tell the
   session something new.

What could go wrong: a version of Claude Code that changes the form of a hook's input makes the four guards refuse
every edit, shell command, agent and wake in a project until the plugin reads it; each refusal says so and has the
session tell the person: that is what failing closed costs. The folder that a hook runs in may not be the session's: a
guard may then refuse in a project that the call does not touch. A record that an older plugin wrote in another form
would now stop the commands; every field checked has been written since rounds had `asked`, which stays optional.

Set aside: writing `meta.json` through a temporary file and a rename (it keeps a write from being cut short, but not a
hand from changing the file); `honsha review` setting a broken round aside by itself, or rebuilding its record from its
pack (either would decide about the round's reports without the person); failing closed on every error of a guard's
own, which neither entry asks for.

Approved: Yes, I approve everything: the eight works of the wave, with their lanes, plans and recommended choices, in two steps.

## Outcome

### What changed

- The `meta.json` of a review round and of an assessment is read through `readRecord` in `scripts/lib/json.ts`, which
  checks the fields that the code reads (`isRoundRecord` in `scripts/lib/review.ts`, `isMeta` in
  `scripts/commands/assess.ts`). A record cut short, or not as the plugin writes it, stops every command that reads it
  with the file's path, where it breaks, and the way out, and repeats none of its text. A round's folder goes on the
  person's word, after which `honsha review` builds the round again; an assessment's record is taken away and
  `honsha assess` writes it anew, the kinds recorded before staying recorded. The hook of an agent's answer then fails
  with code 1 and that error, and keeps nothing.
- `readHoles` reads OSV-Scanner's report through `parseObject`, named by its path: a report that is no JSON object is
  said by its file, and none of its text.
- Every hook reads the platform's input through `readInput` in `scripts/lib/hook.ts`, which never gives the parser's
  error. In a project that has joined, the edit gate, the shell guard, the agent hook and the schedule hook refuse an
  input that is no JSON object with code 2 (`unreadRefusal`), the schedule hook also where only the folder that the
  session was started in is in a project; the hook of an agent's answer fails with code 1 and keeps nothing; the
  prompt hook notes the message as one whose writer is not known. Outside a project each says nothing, and the start
  hook behaves as before.
- `docs/project/conventions.md` (Validation), `docs/project/data-model.md` (Review round) and the README's shell guard
  say it; a lesson in `docs/lessons/hooks.md`.

### Deviations

- The way out of an assessment's record adds that the work's title names the kinds that it was run with, since the
  session cannot read them in the broken file.
- An OSV-Scanner report that is JSON and no object now stops the scan with `must hold one JSON object`, where it was
  read before as a report with no hole: that is what reading it through `parseObject` does.
- The schedule hook now ends through `endHook`, as the edit gate and the shell guard do, since it has two refusals:
  what it prints and its codes are the same.
- After round 1, `isKind` in `scripts/lib/assessment.ts` and `isReviewer` take any value, so that the checks of a
  record need no test of a text before them, which no test could reach; each check of `isRoundRecord`, `isMeta` and
  `isScan` has a wrong record of its own, right in every other field, and its test was seen to fail with the check
  taken out.
- The work was reopened after 0017-review-base-and-pack-names and 0019-key-names-and-levels-help were merged, and
  brought `main` in with a merge: `shownKey` stands beside `readRecord`, and a round's record now checks and carries
  `base`, absent or a commit as `head` is, so that a round read from another base no longer stands; its wrong records
  were seen to fail with each check taken out, and so was the test of 0017 with `base` left out of the round.

### Left over

nothing

### Review

- Round 1, on a0d7c10: reviewer fail (1 medium, 1 low); security-reviewer pass
- Round 2, on 8882408: reviewer pass; security-reviewer pass
- Round 3, on c6d769f: reviewer pass; security-reviewer pass

What the last round left open, in the reviewers' words:

**security-reviewer**: what it left open is not written here, since anyone can read this repository (`public` in `honsha.json`). Its report is on the machine that made the review, in the plugin's folder inside git's own.

### Verification

- `pnpm check`: passed
- `mkdir -p coverage && node --test --experimental-test-coverage --test-reporter=dot --test-reporter-destination=stdout --test-reporter=lcov --test-reporter-destination=coverage/lcov.info`: passed
- gitleaks: no secret in the work's commits
- coverage: the tests run 100% of the 226 lines that the change adds and the coverage report counts, and the profile asks for 90%

Verified on commit c6d769f, 2026-12-13, by `honsha work close`.
