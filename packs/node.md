# Node.js

When: the project runs on Node.js.

1. ES modules, and the `node:` prefix for what Node.js provides. The version is declared (`engines`), and it is the
   same in development, in CI and in production.
2. The standard library first: `node:test`, `fetch`, `parseArgs`, `node:fs/promises`, `node:crypto`, before a
   dependency.
3. The package manager is pnpm, and no other, named in `packageManager`. Install from the lockfile
   (`pnpm install --frozen-lockfile`), and commit `pnpm-lock.yaml`. Let no install script run of a package that you
   did not choose. A project that comes with the lockfile of npm, yarn or bun moves to pnpm in a work of its own,
   before any other change of its dependencies: `pnpm import` makes the lockfile from npm's or yarn's.
4. A version that has just been published is not installed: pnpm waits a day by itself (`minimumReleaseAge`, in
   `pnpm-workspace.yaml`), and the wait is made longer there, never shorter and never switched off. Where the fix of
   a known vulnerability cannot wait, name that package at that version, and nothing wider, in
   `minimumReleaseAgeExclude`, with the advisory in the work's file.
5. Never block the event loop where requests are served: no synchronous I/O and no long computation there. Large data
   goes through streams, joined by `pipeline`, which carries errors and holds back a fast producer.
6. Every rejection is handled. On `unhandledRejection` or `uncaughtException` log, and end the process: do not go on
   in a state that nobody knows.
7. Start another program with its arguments as a list (`spawn`, `execFile`), never as one shell string that holds
   input.
8. Read the environment once, at the start; validate it and pass the values on. No `process.env` across the code.
9. On `SIGTERM` take no new work, finish the work in flight, close the connections, and end.
10. A timeout on every request that goes out and on the server; an `AbortSignal` carries the cancellation.
11. Build paths with `node:path`, resolve them against a known root, and compare them after resolution.
12. The exit code says whether the program succeeded; errors go to stderr.
13. A secret never appears among the arguments, in a log or in an error.
