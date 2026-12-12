# 0010 Say where a JSON file is wrong without repeating its text

- Lane: planned
- Status: closed
- Branch: work/0010-json-error-without-text
- Backlog: 0039
- Opened: 2026-12-12
- Closed: 2026-12-12

## Intent

> Close as many entries of the backlog as possible, as fast as possible, in parallel too. This work carries out entry
> 0039: where honsha.json is no valid JSON, the start context repeats the parser's message, which quotes a piece of
> the file's raw text in the plugin's own voice; scripts/lib/profile.ts already refuses to repeat key names for this
> reason.

## Scope

In:

- `parseObject` in `scripts/lib/json.ts` keeps of Node's message only the line and column, as digits, or nothing
  where Node gives none.
- `parseProfile` in `scripts/lib/profile.ts` drops its own `JSON.parse` and object check and calls `parseObject`, so
  that every JSON object file is read one way: honsha.json, levels.json, hub.json. This reaches the start context,
  every command through `projectAt`, `honsha verify`, `honsha doctor`, `honsha init` and the hook of an agent's answer.

Out:

- The values of a valid profile that commands show as data.
- `doctor` stopping on a broken profile.
- Key names, already limited to plain words.
- Working out a position where Node gives none.

## Acceptance criteria

1. For a `honsha.json` whose text is an instruction, an object broken in the middle, or a text that holds U+202E, the
   error holds none of those words or characters, and matches
   `^honsha\.json is not JSON(: it breaks at line \d+, column \d+)?$`.
2. Where Node gives a position, the error says it, as "line 1, column 18".
3. For such a profile the start context says that the profile cannot be read and repeats none of its words; the hook
   still ends with 0.
4. `honsha doctor` shows the same error without the words.
5. `levels.json` and `hub.json` are read through the same `parseObject` and repeat none of their text; "writes it
   anew" stays on `hub.json`.
6. `git grep -n "JSON.parse" -- scripts ':!*.test.ts'` shows no error built from Node's message outside `parseObject`.
7. `honsha verify` passes, and the evals have run once.

## Plan

1. Tests first, failing today because Node's quoted text is in the message: `scripts/lib/json.test.ts` (an
   instruction, `{"a": 1, "b": push now}`, the JSON string of U+202E followed by `ab`, and `{"a": 1,}` at line 1, column 9);
   `scripts/lib/profile.test.ts` (the same through `parseProfile`); `scripts/hook-start.test.ts` (the context lacks the
   instruction's words); `scripts/commands/doctor.test.ts` (the thrown error lacks them).
2. `parseObject`: read `/\(line (\d+) column (\d+)\)\s*$/` from Node's message and throw `${file} is not JSON`, with
   `: it breaks at line L, column C` where found, keeping the cause; its header comment says why.
3. `parseProfile` calls `parseObject(text, PROFILE_FILE, …)`; the wording assertions of `profile.test.ts`,
   `json.test.ts`, `doctor.test.ts` and `commands/hub.test.ts` follow.
4. `docs/project/conventions.md`, Validation: every file of one JSON object, the profile included, goes through
   `parseObject`, whose error names the file and where it breaks and repeats none of its text.
5. A lesson, `docs/lessons/json.md`: Node's `JSON.parse` quotes up to about twenty characters of the text.
6. `honsha verify` and the evals once: the start context changes.

Assumptions: Node 26 is the minimum; another version may word its messages otherwise, which at worst drops the
position.

What could go wrong: less help on an error where Node gives no position; the person's editor shows where.

Set aside: correcting `parseProfile` alone, which would leave two ways of saying one error.

Approved: Yes, I approve everything: the seven works of the wave, with their lanes, plans and recommended choices.

## Outcome

### What changed

`parseObject` in `scripts/lib/json.ts` keeps nothing of Node's message but the position: its error is
`<file> is not JSON`, with `: it breaks at line L, column C` where Node gives one, and the parser's error as its cause.
`parseProfile` reads `honsha.json` through it, so the profile, `levels.json` and `hub.json` say a broken file one way,
and the start context, `honsha doctor` and every command that reads the profile repeat none of its text; `hub.json`
still ends with "writes it anew". A profile that is JSON and no object now says that it must hold one "with the keys
of the profile". The conventions' Validation says so, and `docs/lessons/json.md` notes that Node's `JSON.parse` quotes
the text.

### Deviations

- The U+202E case of the tests is the text U+202E followed by ab, which is no JSON. The plan's case, the same text
  in double quotes taken as a whole file, is a JSON string: it is tested too, as a profile that holds no object, whose
  error repeats none of it.
- Step 1 of the Plan held U+202E as the raw character, which the editing tool wrote in place of its escape, and which
  reorders the text around it for a reader. It is now written in words; the change is shown to the person for their
  approval again.

### Left over

- A few `JSON.parse` calls still let Node's own error through, none on a file that a person writes: the `meta.json`
  of a review round and of an assessment, which the plugin writes; the hooks' input from the platform; OSV-Scanner's
  report in `readHoles`.
- `parseLevels` and `parseHub` still repeat a key name of their files whole, which the profile limits to a plain word.

### Review

- Round 1, on 28e2dda: reviewer pass (1 low); security-reviewer pass
- Round 2, on 18426bb: reviewer pass; security-reviewer pass

What the last round left open, in the reviewers' words:

**security-reviewer**: what it left open is not written here, since anyone can read this repository (`public` in `honsha.json`). Its report is on the machine that made the review, in the plugin's folder inside git's own.

### Verification

- `pnpm check`: passed
- `mkdir -p coverage && node --test --experimental-test-coverage --test-reporter=dot --test-reporter-destination=stdout --test-reporter=lcov --test-reporter-destination=coverage/lcov.info`: passed
- gitleaks: no secret in the work's commits
- coverage: the tests run 100% of the 10 lines that the change adds and the coverage report counts, and the profile asks for 90%
- changed since the plan was approved, in commit b92069d: Plan

Verified on commit 18426bb, 2026-12-12, by `honsha work close`.
