import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FAILS, PASSES, run } from "./run-testing.ts";
import { shellBeside } from "../../base/commands.ts";
import { mustGit } from "../../base/git.ts";
import { commitFile, isolateGit, temporaryFolder, temporaryRepository } from "../../base/testing.ts";
import { runVerify } from "./run.ts";
import { test } from "node:test";

isolateGit();

test("commands that pass print one line each, and their output stays in the log", () => {
  const { passed, results, lines, logFile } = run(temporaryRepository(), [PASSES, PASSES]);
  assert.ok(passed);
  assert.equal(results.length, 2);
  assert.equal(lines.length, 2);
  assert.ok(lines.every((line) => line.startsWith("passed   ") && !line.includes("123456\n")));
  assert.match(readFileSync(logFile, "utf8"), /123456\r?\n123456/);
});

test("the first command that fails shows its output and stops the rest", () => {
  const { passed, results, lines } = run(temporaryRepository(), [PASSES, FAILS, PASSES]);
  assert.equal(passed, false);
  assert.deepEqual(
    results.map((result) => result.passed),
    [true, false],
  );
  const shown = lines.join("\n");
  assert.match(shown, /failed   node -e/);
  assert.match(shown, /654321/);
  assert.doesNotMatch(shown, /^ {2}123456/m);
});

test("where there is no sh the checks stop, and say where it comes from", () => {
  assert.throws(
    () => runVerify(temporaryRepository(), [PASSES], () => {}, null),
    /^Error: the commands of `verify` run in `sh` on every machine, .* Git for Windows: none was found beside git\. Tell the person, who installs it$/,
  );
});

test("on Windows the sh is the one that comes with git, found from where git keeps its own programs", () => {
  // The paths are of Windows, on whatever system the test runs.
  const core = String.raw`C:\Git\mingw64\libexec\git-core`;
  const wrapper = String.raw`C:\Git\bin\sh.exe`;
  const plain = String.raw`C:\Git\usr\bin\sh.exe`;
  assert.equal(
    shellBeside(core, (path) => path === wrapper || path === plain),
    wrapper,
  );
  assert.equal(
    shellBeside(core, (path) => path === plain),
    plain,
  );
  assert.equal(
    shellBeside(core, () => false),
    null,
  );
});

test("a long output is cut to its last lines", () => {
  const long = "node -e \"for (let i = 1; i <= 200; i++) console.log('line', i); process.exit(1)\"";
  const shown = run(temporaryRepository(), [long]).lines.join("\n");
  assert.match(shown, /the last 40 lines of 200/);
  assert.match(shown, /line 200/);
  assert.doesNotMatch(shown, /line 160\n/);
});

test("the log is in git's folder, where nothing is committed", () => {
  const repository = temporaryRepository();
  const { logFile } = run(repository, [PASSES]);
  assert.ok(existsSync(logFile));
  assert.match(logFile.replaceAll("\\", "/"), /\/\.git\/honsha\/verify\.log$/);
});

test("the log opens with the commit that was checked, and says when the files were not all committed", () => {
  const repository = temporaryRepository();
  assert.match(readFileSync(run(repository, [PASSES]).logFile, "utf8"), /^honsha verify, on no commit\n/);
  commitFile(repository, "one.txt", "one\n");
  const commit = mustGit(repository, "rev-parse", "HEAD");
  assert.match(readFileSync(run(repository, [PASSES]).logFile, "utf8"), new RegExp(`^honsha verify, on ${commit}\n`));
  writeFileSync(join(repository, "two.txt"), "two\n");
  assert.match(
    readFileSync(run(repository, [PASSES]).logFile, "utf8"),
    new RegExp(`^honsha verify, on ${commit}, with changes that are not committed\n`),
  );
});

test("no command, or no repository, is an error and not a pass", () => {
  assert.throws(() => run(temporaryRepository(), []), {
    message:
      "no command that checks the project is set, so no change can be reviewed or end: ask the person which commands check the project, a build or a lint where it has no tests, and add them to `verify` in honsha.json, as a change like any other",
  });
  assert.throws(() => run(temporaryFolder(), [PASSES]), /is not a git repository/);
});
