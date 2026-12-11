# Quality assessment

- Assessed: 2026-12-11
- Commit: de042f1420fbc8a2247b1df43df6364b9d006a1f
- Work: 0002-assessment
- Findings: 3 medium, 4 low

## Summary

The code is in good shape for its size. Git is started in one place (`scripts/lib/git.ts`) and every other program through `scripts/lib/programs.ts`. The profile is parsed once, at the boundary, and refuses unknown keys. The logic that works on text alone (`work.ts`, `review.ts`, `assessment.ts`, `changed.ts`, `lessons.ts`) is kept apart from the commands that do I/O. The rules for a work's state carry their reasons in comments. The tests are named after behaviours and run against real temporary repositories, with a home and a git config of their own. They cover the guards' edge cases, and most of them would fail if the code were wrong. CI runs types, lint, knip, format and tests with pinned actions and scanners. The shortfalls are structural, and none is a wrong result on a path used today:

- The gates that a work passes live in two functions.
- The layering that `docs/project/` describes is not the one the code has, and no check holds it.
- The assessment discards a warning about a stale default branch.

I would correct the duplicated gates first, since the next gate added will have to be added twice.

## Findings

1. [medium] scripts/commands/review.ts:258 — The same four gates run in two places: `review()` (lines 258-274) and `examine()` in `scripts/commands/work.ts:254-276`. The gates are the checks of `verify`, the secrets scan, the dependency scan and the coverage of added lines. The two already differ in order: review runs verify, secrets, dependencies, coverage; close runs secrets, verify, coverage, dependencies. They also differ in how a failure is reported (each one thrown, against secrets gathered with other problems). So a new gate, or a change to one, must be made twice and kept in step by hand. Both functions are also long and do several things at once: `review()` is about 150 lines covering validation, deciding the round, the gates and writing the pack (Code 6, Code 2). To correct it: move the gate sequence into one function that returns each result and its problem, and have `review` and `examine` both call it.

2. [medium] scripts/lib/testing.ts:8 — The import boundaries in `docs/project/conventions.md:8-11` and `architecture.md:33` are broken in several places, and no check would notice:
   - `scripts/lib/testing.ts:8` imports `../commands/work.ts`, which the convention forbids for `scripts/lib/`.
   - The hooks import commands (`scripts/hook-start.ts:7`, `scripts/hook-agent-stop.ts:11-12`), although the documents say `scripts/lib/` is "what the commands and the hooks share".
   - The commands import each other widely (`scripts/commands/work.ts:48-60`, `assess.ts:41`, `doctor.ts:26-28`). In effect `commands/review.ts`, `scans.ts`, `measures.ts` and `lesson.ts` are a second shared layer that the documents do not name.
   - `scripts/dev-evals.ts:19,44` starts git without `lib/git.ts`.

   Neither `knip.json` nor `.oxlintrc.json` holds an import rule. The cost is a document that misleads every reader and reviewer, and layering that drifts unseen (Code 4, Code 19, principle 8). To correct it: move what hooks and other commands share (`changedPaths`, `reviewStanding`, `readRounds`, `reviewKeep`, `assessKeep`, `workSecrets`, `workDependencies`, `verifyAfresh`, `workCoverage`, `lessonTopics`) into `scripts/lib/`, move the test helper out of it, and add a test that fails when a file under `scripts/lib/` imports from `scripts/commands/`.

3. [medium] scripts/commands/assess.ts:108 — `openAssessment` calls `workNew` with a log that discards everything (`() => {}`). That includes the warning from `catchUp` (`scripts/commands/work.ts:100-101`) that origin did not answer, so the default branch may be behind it. The assessment then goes on, and its pack says the commit is "the tip of `main` when the assessment began" (`scripts/lib/assessment.ts:242`). That claim may be false, and nobody is told (principle 5, Code 10). To correct it: pass `workNew` a log that drops only the two lines `openAssessment` prints itself, and forwards the rest.

4. [low] scripts/lib/verify.ts:92 — When the `sh` of a `verify` command cannot start, `result.error` is never read. The person sees `failed <command>` with an empty tail of the log, and no cause (Code 9). To correct it: when `result.error` is set, log its message and write it to `verify.log`.

5. [low] scripts/commands/review.ts:71 — The state files in git's folder are parsed with a bare `JSON.parse` and a cast, with no check: `meta.json` of a round here, and of an assessment in `scripts/commands/assess.ts:172`. A file cut short, for example by an interrupted write, makes every later `review`, `work check` or `assess` fail with a bare `SyntaxError` that names neither the file nor what to do (Code 7, Code 9). To correct it: read both files through one checked parser that names the file and says to run the command that rewrites it.

6. [low] scripts/lib/levels.ts:10 — There are three levels, `light`, `standard` and `strong`, but every agent maps to `strong` (lines 27-32). Even so, `honsha levels set light model x` succeeds and prints `ok`, and the setting affects nothing (principle 2, Code 12). To correct it: keep only `strong` until a second level has an agent, or refuse to set a level that no agent uses.

7. [low] docs/project/conventions.md:15 — Two statements in `docs/project/` do not match the code (Code 19):
   - The document says a command's arguments are validated with `parseArgs` in `scripts/cli.ts`. Only `init` and `work new` use it; the other commands take positionals by hand (`scripts/cli.ts:92`, `161`, `221`), so a word that looks like an option is taken as a value.
   - `docs/project/data-model.md:7` does not list `scripts/lib/assessment.ts` among the definitions, although it defines the form of the assessment report. Its description of a review round leaves out the `asked` mark, which decides whether a failed round may run again (`scripts/commands/review.ts:244`).

   To correct it: change the two documents to say what the code does.

## Not read

- `evals/` (28 files): not opened.
- `agents/*.md`, `skills/*/SKILL.md`, `core/*.md` and `templates/project/*`: only searched (for finding formats and command names), not read whole.
- `.claude-plugin/*.json`, `pnpm-lock.yaml`, `.prettierrc.json`, `.prettierignore`, `.gitattributes`, `LICENSE`: not read.
- `scripts/commands/topics.ts`: not read.
- Of the tests I read `scripts/lib/testing.ts`, the first half of `scripts/commands/review.test.ts`, part of `scripts/hook-shell.test.ts` and `scripts/lib/levels.test.ts`. The other test files were only searched, so how well they cover the shell parser in `scripts/lib/gate.ts` and the close in `scripts/commands/work.ts` is judged from their names and the parts I opened.

I could run nothing, so I could not confirm that `pnpm check`, `node --test` or the coverage command pass on this commit. CI runs on Linux only, and I could not judge how the code paths specific to Windows behave (`shellBeside`, `NoDefaultCurrentDirectoryInExePath`, `bin/honsha.cmd`).

My prompt held only the pack's path, so there was nothing else to ignore.

For the security assessment to judge:

- `scripts/lib/scan.ts:123` runs the tools' version commands with `shell: true` in the folder the process runs in.
- `honsha.json`'s `sensitivePaths` does not list `scripts/lib/project.ts` or `scripts/commands/work.ts`, which hold the person's word and the close.
