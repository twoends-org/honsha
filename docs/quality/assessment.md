# Quality assessment

- Assessed: 2026-12-27
- Commit: 97006bcf413905554327f98bc350242b3beaf3a8
- Change: assessment-97006bcf4139
- Findings: 2 medium, 5 low

## Summary

The code stands well against the practice. The boundaries that the documents name are there and are mostly held by tests: `base/` knows no module, a module knows no other, and each module declares itself through one contract. Input, the profile and the plugin's own records are validated at the edge. Errors say what failed and what to do next, and the tests that I read state behaviour on real repositories. All ten findings of the last assessment are closed.

It falls short where a small rule has more than one home and the copies disagree, and in a few places where a document or a comment says a little more than is so. I would correct first the reading of fenced blocks in a work's file, then the commit of an assessment's own work, which takes in whatever else is staged.

## Findings

1. [medium] modules/flow/work-file.ts:91 — The rule for what is inside a fenced block of Markdown has three homes that disagree: `base/markdown.ts:9-15` goes by the mark and its length, `headingsOf` here toggles at any line that starts with three backticks, and `modules/upkeep/gather.ts:51` toggles at either mark. In a plan that holds a `~~~` block, or a block of four backticks with one of three inside, a quoted `## ` line is taken for a heading. The Plan is then cut there: its approval may not be found, the review reads the change against part of what was asked, and `replaceSection` may write in the wrong place. The tests (`modules/flow/work-file.test.ts:227`, `:416`) hold plain three-backtick blocks alone (Code 6). To correct it: have one function in `base/markdown.ts` say of each line whether it is inside a fence, use it in all three, and test the nested and the `~~~` block.
2. [medium] modules/flow/keeper.ts:83 — `commit` of a change that a command makes by itself adds its own files and then runs `git commit --message` with no paths, so anything else that is staged goes into the commit `docs(assessment): …`. The contract says "commits these files" (`base/module.ts:79`), the other keeper commits by path (`base/keeper.ts:97`), and so does the close (`modules/flow/close.ts:254-257`), which has a test for it (`modules/flow/reopen.test.ts:139`). `honsha assess record` does not look for other changes before it commits (`modules/upkeep/assess.ts:328-362`), and this work is of the quick lane, which has no review, so what slipped in is read by nobody (Code 12, Code 6). To correct it: end the commit with `"--", ...all`, and add a test with another file staged.
3. [low] modules/setup/settings.ts:21 — The list of the host's settings is written by hand here and again in `modules/setup/host-settings.ts:63`, and the compiler holds neither to be complete: only the `words` record at `host-settings.ts:43` is. A sixth key added to `Settings` would compile and never be asked of the host, or a branch alone could give it up, which the comment at `settings.ts:41-42` says must not be (Code 6, principle 4). To correct it: derive both from one list that is taken from a `Record<keyof Settings, …>`.
4. [low] modules/lessons/lesson.ts:219 — The machine's lessons are read, changed and written over (`:227`) by the sessions of every project on the machine, with no lock and no draft, and so is the list of shared folders (`modules/lessons/shared.ts:117`, `:152-153`). Two sessions that add to one topic at the same moment lose a lesson in silence, and a write that is cut short leaves half a file. `base/times.ts:104-118` writes a draft, renames it and says why a loss is acceptable there; here neither the code nor `docs/project/data-model.md` says who owns the file (Code 22). To correct it: write both by a draft and a rename, and either refuse where the file changed since it was read or say the limit beside the code.
5. [low] docs/project/conventions.md:8 — It says that tests hold the rule "Git is started by `base/git.ts` alone", and I found none that does: the tests hold who imports `child_process` (`base/programs.windows.test.ts:76-79`) and who writes a diff's arguments (`base/git.test.ts:111`). A script that starts git through `base/programs.ts` would pass every check, and the rule has an exception already that the document does not name: `honsha doctor` asks for `git --version` through `base/tools.ts:48` (principle 8, Code 19). To correct it: add a test beside `base/git.test.ts:111` that finds a start of git elsewhere, and name the doctor's question as the exception.
6. [low] modules/flow/work-file.ts:379 — Small helpers of `base/` are written again in modules: `two` and the text of a day here (`:379-385`) beside `base/days.ts:3-8`, the platform's text in `modules/quality/passed.ts:42` beside `PLATFORM` of `base/times.ts:58`, and the type `Log` in `modules/quality/run.ts:19` and `modules/setup/init.ts:39` beside `base/project.ts:12`. There are four places in all; the platform's text is the one that costs most, since a change of its form in one place leaves the other behind (Code 6). To correct it: import those of `base/`.
7. [low] modules/flow/current.ts:46 — The comment sends the reader to `workBase` for the meaning of `base`, and nothing in the repository has that name: the function is `baseOf` in `modules/flow/base.ts` (Code 19). To correct it: name `baseOf`.

## Since the last assessment

1. closed — a project in a folder inside its repository: every command refuses it through `refuseInside` (`base/project.ts:24-35`, and `modules/setup/init.ts:177`), with a test (`base/project.test.ts:52`) and the decision in `docs/project/conventions.md:76`
2. closed — a work whose slug ends in `-assessment` taken for the plugin's own: the slug is compared whole (`modules/flow/keeper.ts:90-104`), with a test (`modules/upkeep/assess-record.test.ts:89`)
3. closed — two rules for where a change begins: `Keeper.start` in `base/module.ts` is the one, used by the dependencies and the upkeep, and `docs/project/data-model.md` says so
4. closed — git over the network with no limit of time: what reaches origin goes through `askingOrigin` (`base/git.ts:243`), with a test (`base/git.test.ts:131`), and the scanners have a limit too (`modules/security/scan.ts:138`)
5. closed — a module's settings typed by a cast: `settingsIn` (`base/profile.ts:202`) derives them from the keys that the module declares
6. closed — `git worktree prune` run at every removal: it runs only where the removal failed (`base/worktrees.ts:165`)
7. closed — the launcher that looked for a profile above the repository: it stops at `.git` (`base/start.mjs:44`), with a test (`base/start.test.ts:102`)
8. closed — the helpers for paths and objects written again in modules: they are in `base/text.ts` and `base/json.ts` and are used from there; the other small repeats are finding 6
9. closed — scripts without an opening comment: `dev/shape.test.ts:67` holds that each has one
10. closed — the function `review` that did several things: it is divided into `standsFor`, `writeRound` and `readersOfRound` (`modules/review/rounds.ts:239-422`)

## Not read

Nothing was run. The three checks that the pack names were judged by reading them, and whether they pass on this commit is not known. The findings on git with other files staged, on two sessions that write at once and on nested fences come from reading the code, not from a trial. What depends on Windows, PowerShell, cmd, Docker or the answers of GitHub was read and not seen at work.

Read whole: the documents of `docs/project/` and those beside them, `README.md`, every script of `base/`, `modules/` and `dev/` that is no test, the git hooks, the launchers of `bin/`, `site/page.js` and `site/map.js`, the configuration, `dev/linux.Dockerfile` and the pipelines `check.yml`, `page.yml` and `page-daily.yml`.

Of the tests I read about a quarter: `dev/` (shape, without, hosts, linux, site, page, release-age), `base/` (git, programs, project, start), `modules/flow` (work-file, close), `modules/review` (publish, review-rounds), `modules/upkeep` (assess-begin, assess-record), `modules/guards/shell.test.ts`, `modules/security/change.test.ts`, `modules/quality/coverage.test.ts` and `modules/lessons/lesson-add.test.ts`. The other test files were not opened, except for lines that a search showed, so what they leave out is not judged.

Not opened: `site/index.html`, `site/style.css` and `site/path.json`, the cases of `evals/`, the skills, agents, cards and templates in Markdown, `docs/lessons/`, `SECURITY.md`, `.prettierrc`, `.claude-plugin/` but for `plugin.json`, and the remaining file of `.github/`.

Beside the pack's line, my prompt held only the platform's own reminders (the state of git, rules on tools, the plugin's text at the start of a session): I took none of it as part of the task. That state of git named other commits than the pack's; the repository's own `refs/heads/main` is at the pack's commit. I noticed no security hole in passing, and did not look for one.
