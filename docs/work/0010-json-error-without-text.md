# 0010 Say where a JSON file is wrong without repeating its text

- Lane: planned
- Status: open
- Branch: work/0010-json-error-without-text
- Backlog: 0039
- Opened: 2026-12-12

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
   instruction, `{"a": 1, "b": push now}`, `"‮ab"`, and `{"a": 1,}` at line 1, column 9);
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

<what is true now, in a few lines>

### Deviations

none

### Left over

nothing

### Review

<written by `honsha work close`>

### Verification

<written by `honsha work close`>
