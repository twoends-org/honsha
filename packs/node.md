# Node.js

When: the project runs on Node.js.

1. ES modules, and the `node:` prefix for what Node.js provides. The version is declared (`engines`), and it is the
   same in development, in CI and in production.
2. The standard library first: `node:test`, `fetch`, `parseArgs`, `node:fs/promises`, `node:crypto`, before a
   dependency.
3. Install from the lockfile (`pnpm install --frozen-lockfile`, or the manager's own), and commit the lockfile. Let no
   install script run of a package that you did not choose.
4. Never block the event loop where requests are served: no synchronous I/O and no long computation there. Large data
   goes through streams, joined by `pipeline`, which carries errors and holds back a fast producer.
5. Every rejection is handled. On `unhandledRejection` or `uncaughtException` log, and end the process: do not go on
   in a state that nobody knows.
6. Start another program with its arguments as a list (`spawn`, `execFile`), never as one shell string that holds
   input.
7. Read the environment once, at the start; validate it and pass the values on. No `process.env` across the code.
8. On `SIGTERM` take no new work, finish the work in flight, close the connections, and end.
9. A timeout on every request that goes out and on the server; an `AbortSignal` carries the cancellation.
10. Build paths with `node:path`, resolve them against a known root, and compare them after resolution.
11. The exit code says whether the program succeeded; errors go to stderr.
12. A secret never appears among the arguments, in a log or in an error.
