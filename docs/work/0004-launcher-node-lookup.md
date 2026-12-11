# 0004 Start Node.js from the launcher by a path that a project's folder cannot supply, and list the launchers and the files of the person's word among the sensitive paths

- Lane: planned
- Status: closed
- Branch: work/0004-launcher-node-lookup
- Backlog: 0033
- Opened: 2026-12-11
- Closed: 2026-12-12

## Intent

> 0033: High finding of the security assessment of 2026-12-11: bin/honsha.cmd starts node by its name, and cmd looks
> in the current folder before PATH, so a repository that holds its own node.exe, node.cmd or node.bat at its root
> runs it with the person's rights at any honsha command run there, as during a join. Close it as
> scripts/lib/programs.ts does for the plugin's own programs (NoDefaultCurrentDirectoryInExePath inside setlocal).
> Find out too how Claude Code starts the hooks of hooks/hooks.json on Windows, which also name node without a path:
> if the session's folder is searched, the same file runs at every session start.

> 0034: The security assessment of 2026-12-11 noted that the profile's sensitivePaths leaves out
> scripts/lib/project.ts and scripts/commands/work.ts, which hold the person's word and the close; bin/honsha.cmd, the
> launcher of the high finding, is not listed either.

## Scope

In:

- `bin/honsha.cmd`: inside `setlocal`, it sets `NoDefaultCurrentDirectoryInExePath` before it names `node`, to the
  value `honsha` where the host has not set it, and leaves the host's value where it has.
- `bin/honsha.cmd`, from round 1 on and at the person's word: it finds its own folder in a subroutine, where `%~dp0`
  names the launcher's folder even when `cmd` called the launcher by its name in quotes, for there `%~dp0` names the
  current folder; so the `scripts/start.mjs` that it starts is the plugin's, never one that a project holds.
- `scripts/lib/programs.ts`: it takes the value `honsha` for a host that said nothing, so that a command of the
  project's own, as one of `verify`, keeps the host's environment whichever launcher started the plugin.
- `honsha.json`: `sensitivePaths` lists `bin` (both launchers), `scripts/lib/project.ts`,
  `scripts/commands/work.ts`, and `scripts/lib/programs.ts`, the launcher's counterpart for the plugin's own programs,
  which the assessment did not name; from round 1 on and at the person's word, `hooks/hooks.json`, which says what
  runs at every hook, and `scripts/lib/git.ts` and `scripts/lib/verify.ts`, which hand the host's environment to git
  and to the profile's commands.
- The tests of the launcher (`scripts/start.test.ts`) and of `programs.ts` (`scripts/lib/programs.test.ts`).
- A lesson of the project on how Claude Code starts the hooks of `hooks/hooks.json` on Windows.

Out:

- `hooks/hooks.json`, which stays as it is. Claude Code 2.1.340 on Windows sets `NoDefaultCurrentDirectoryInExePath`
  when it starts, and passes it to the hooks: with the variable taken out of the environment that started Claude
  Code, a `node.exe`, a `node.cmd` or a `node.bat` in the session's folder was not started by a hook, in the form with
  `args` nor in the form that goes through the shell. The plugin could not name `node` by a path there anyway.
- `bin/honsha`: `sh` does not look for a program in the current folder.
- `scripts/lib/project.ts`, `scripts/commands/work.ts`, `hooks/hooks.json`, `scripts/lib/git.ts` and
  `scripts/lib/verify.ts` themselves: the work lists them and changes none.

## Acceptance criteria

1. On Windows, `bin/honsha.cmd` run from a folder that holds a program named `node.exe` starts the Node.js of the
   PATH, not that program, whether or not the host has set `NoDefaultCurrentDirectoryInExePath`.
2. The launcher hands its arguments and its exit status through unchanged, and the variable does not stay set in a
   `cmd` that called it.
3. A command of the project's own runs with what the host says of the variable, whether the plugin was started
   through `bin/honsha.cmd` or not.
4. `sensitivePaths` lists `bin`, `scripts/lib/project.ts`, `scripts/commands/work.ts`, `scripts/lib/programs.ts`,
   `hooks/hooks.json`, `scripts/lib/git.ts` and `scripts/lib/verify.ts`.
5. How Claude Code starts the hooks of `hooks/hooks.json` on Windows, and why they need no change, is written down as
   a lesson of the project.
6. `honsha verify` passes.
7. On Windows, `bin/honsha.cmd` called by its name in quotes, as `"honsha"` and as `call "honsha"`, from a folder
   whose parent holds a `scripts/start.mjs`, starts the plugin's own `scripts/start.mjs`, and still hands its
   arguments and its exit status through unchanged.

## Plan

1. Test first, in `scripts/start.test.ts`, on Windows alone: copy `bin/honsha.cmd` into a temporary plugin folder
   whose `scripts/start.mjs` prints the Node.js that runs it, the variable and its arguments, and ends with a status
   that it is given. Run it with `cmd` from a folder that holds `whoami.exe` copied as `node.exe`, once with the
   host's variable unset and once set, and once from a `cmd` that calls it and then says whether the variable is
   still set. Watch it fail on the launcher of today: the planted program runs.
2. `bin/honsha.cmd`: a comment that says why, `setlocal`, then
   `if not defined NoDefaultCurrentDirectoryInExePath set "NoDefaultCurrentDirectoryInExePath=honsha"`, then the
   line of today.
3. Test first, in `scripts/lib/programs.test.ts`: on a host whose variable is `honsha`, the plugin's own programs run
   with the variable set, and `hostEnvironment()` and what git hands on leave it unset. Then `programs.ts` reads
   `honsha` as no value.
4. `honsha.json`: the four paths in `sensitivePaths`.
5. The lesson, with `honsha lesson add project windows`.
6. `honsha verify`, the review rounds, the check.

From round 1 on, at the person's word:

7. Test first, in the test of step 1: the copied launcher's folder goes on the PATH, and the test runs from a folder
   whose parent holds a `scripts/start.mjs` of its own; it calls the launcher as `"honsha"` and as `call "honsha"`.
   Watch it fail on the launcher of round 1: the parent's `start.mjs` runs.
8. `bin/honsha.cmd`: a subroutine, which `call` reaches with no argument, keeps the plugin's folder from `%~dp0` in
   a variable; the line that starts `node` clears that variable after `cmd` has read it, so that Node.js does not
   get it; and that line stays the last one that runs, so that its status is the launcher's.
9. `honsha.json`: the three paths in `sensitivePaths`.
10. `honsha verify`, round 2, the check.

It assumes that `cmd` reads the variable from its own environment when it looks for a program named without a folder,
and that any value turns that lookup off: both held when tried on this kind of host, and they are what Windows
documents. It assumes too that no host sets the value `honsha` itself.

What could go wrong: the test runs on Windows alone and the pipeline runs on Linux, so only a check on Windows sees it
fail; a PATH that names `.` itself still finds a program in the current folder, which is the host's choice and not
the plugin's; a program that the project's own command starts through `cmd` and that relies on the lookup in its
folder would fail where the variable leaks to it, which step 3 prevents.

Considered and set aside:

- Always setting the variable to `1`: simpler, but a command of the project's own started through `bin/honsha.cmd`
  would then run with it, unlike one started through `bin/honsha`.
- Finding the full path of `node` first (`where $PATH:node`, or `%~$PATH:` of `for`) and starting it by that path:
  more code, and `for` finds one extension alone, so a `node.cmd` on the PATH would be missed.
- A change to `hooks/hooks.json`: nothing to close there, as the scope says.
- Listing `bin/honsha.cmd` alone: `bin/honsha` is the same kind of file.
- Handing the arguments to the subroutine (`call :start %*`): `call` reads them a second time, which changes a `%`
  or a `^` that they hold.
- An `exit /b` after the line that starts `node`: on this kind of host it lost the status of Node.js.

Approved: I approve the plan; after round 1, yes, widen the scope, and I approve the widened plan

## Outcome

### What changed

- `bin/honsha.cmd` sets `NoDefaultCurrentDirectoryInExePath` inside `setlocal` before it names `node`, to `honsha`
  where the host set nothing, and finds its own folder in a subroutine: neither the `node` nor the `start.mjs` that
  it starts can come from the current folder or the one above it, and Node.js gets no other variable of its own.
- `scripts/lib/programs.ts` reads `honsha` as a host that said nothing, so that the project's own commands keep the
  host's environment whichever launcher started the plugin.
- `honsha.json` lists seven more `sensitivePaths`: `bin`, `hooks/hooks.json`, `scripts/lib/git.ts`,
  `scripts/lib/verify.ts`, `scripts/lib/programs.ts`, `scripts/lib/project.ts` and `scripts/commands/work.ts`.
- `docs/lessons/windows.md` holds two lessons: how Claude Code starts the hooks on Windows, and why
  `hooks/hooks.json` needs no change; and where `%~dp0` points when `cmd` calls a batch file by its name in quotes.

### Deviations

- After round 1, at the person's word, the scope grew by the launcher's own folder and by three sensitive paths,
  `hooks/hooks.json`, `scripts/lib/git.ts` and `scripts/lib/verify.ts`; the plan grew by steps 7 to 10 and the
  criteria by number 7, and the person approved them again.

### Left over

- The test of the launcher runs on Windows alone, and the pipeline runs on Linux: a later change of `bin/honsha.cmd`
  is checked only where the tests run on Windows.
- `hooks/hooks.json` names `node` without a folder, which holds as long as Claude Code sets the variable when it
  starts; the lesson says how to check that again on a newer Claude Code.

### Review

- Round 1, on b94457d: reviewer pass; security-reviewer pass
- Round 2, on 64acf91: reviewer pass (1 low); security-reviewer pass
- Round 3, on b3e8ed3: reviewer pass; security-reviewer pass

What the last round left open, in the reviewers' words:

**security-reviewer**: what it left open is not written here, since anyone can read this repository (`public` in `honsha.json`). Its report is on the machine that made the review, in the plugin's folder inside git's own.

### Verification

- `pnpm check`: passed
- `mkdir -p coverage && node --test --experimental-test-coverage --test-reporter=dot --test-reporter-destination=stdout --test-reporter=lcov --test-reporter-destination=coverage/lcov.info`: passed
- gitleaks: no secret in the work's commits
- coverage: the tests run 100% of the 4 lines that the change adds and the coverage report counts, and the profile asks for 90%
- changed since the plan was approved, in commit 72d38b9: Scope, Acceptance criteria, Plan

Verified on commit 574cda8, 2026-12-12, by `honsha work close`.
