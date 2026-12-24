import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runInShell, shellBeside } from "../../base/commands.ts";
import { mustGit } from "../../base/git.ts";
import { commitFile, isolateGit, temporaryFolder, temporaryRepository } from "../../base/testing.ts";
import { runVerify } from "./run.ts";
import { test } from "node:test";

isolateGit();

const PASSES = 'node -e "console.log(123456)"';
const FAILS = 'node -e "console.log(654321); process.exit(3)"';

function run(root: string, commands: string[], shell?: string) {
  const lines: string[] = [];
  return { ...runVerify(root, commands, (line) => lines.push(line), shell), lines };
}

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

test("the commands run in sh on every host: one that is written once holds alike on each", () => {
  // The shell of Windows itself takes neither of these.
  const { passed, lines } = run(temporaryRepository(), [
    `CHECKED=yes node -e "process.exit(process.env.CHECKED === 'yes' ? 0 : 1)"`,
    "test -d .git && true",
  ]);
  assert.ok(passed, lines.join("\n"));
});

test("a command reaches sh as it is written, its backslashes and its quotes with it", () => {
  const { passed, lines } = run(temporaryRepository(), [
    String.raw`test 'a\\b' != 'a\b'`,
    String.raw`test "$(printf '%s' 'two\\\\pairs "quoted" end\\')" = 'two\\\\pairs "quoted" end\\'`,
  ]);
  assert.ok(passed, lines.join("\n"));
});

test("what the shell itself writes is in the log and is shown, as what the programs that it starts write", () => {
  const repository = temporaryRepository();
  const wrote = run(repository, [
    "echo the-shell-wrote; echo and-to-its-errors >&2; node -e \"console.log('a-program-wrote')\"; exit 4",
  ]);
  assert.equal(wrote.passed, false);
  assert.match(wrote.lines.join("\n"), /^ {2}the-shell-wrote\n {2}and-to-its-errors\n {2}a-program-wrote$/m);
  assert.match(readFileSync(wrote.logFile, "utf8"), /^honsha verify, on no commit\nthe-shell-wrote\r?\n/);
  // A program that is not there, and a command that the shell cannot read, say so in its words.
  // The line that names the failed command holds its text too: what the shell said is among the indented ones.
  assert.match(
    run(repository, ["no-such-program-of-honsha --flag"]).lines.join("\n"),
    /^ {2}.*no-such-program-of-honsha.*not found/m,
  );
  assert.match(run(repository, ["if then"]).lines.join("\n"), /^ {2}.*(syntax error|unexpected)/im);
});

test("a shell that cannot start says why, under the command that failed and in the log", () => {
  const shell = join(temporaryFolder(), "no-such-shell-of-honsha");
  const { passed, results, lines, logFile } = run(temporaryRepository(), [PASSES, PASSES], shell);
  assert.equal(passed, false);
  assert.deepEqual(results, [{ command: PASSES, passed: false }]);
  assert.equal(lines[0], `failed   ${PASSES}`);
  assert.match(lines[1] ?? "", /^ {2}the shell did not start: .*no-such-shell-of-honsha.*ENOENT/);
  assert.match(readFileSync(logFile, "utf8"), /^the shell did not start: .*no-such-shell-of-honsha.*ENOENT/m);
});

test("a command that is run alone says why it has no status: no shell, one that cannot start, or its time is past", () => {
  const root = temporaryRepository();
  const log = join(root, "log");
  assert.deepEqual(runInShell(root, "echo one; exit 3", log), { status: 3 });
  assert.match(readFileSync(log, "utf8"), /^one\r?\n$/);
  const why = (options: Parameters<typeof runInShell>[3]): string => {
    const ended = runInShell(root, "sleep 3", log, options);
    assert.equal(ended.status, null);
    return ended.status === null ? ended.why : "";
  };
  assert.match(why({ shell: null }), /^there is no `sh` for it: none was found beside git/);
  assert.match(why({ shell: join(root, "no-such-shell") }), /^the shell did not start: .*ENOENT/);
  assert.equal(why({ limit: 500 }), "it had not ended after 0.5 s, and `sh` was stopped");
});

test("a shell that a signal ends fails its command, and the log says nothing more of it", () => {
  // Where the shell is of Windows, it ends with a status of its own, and not by a signal.
  const { passed, logFile } = run(temporaryRepository(), ["echo one; kill -KILL $$"]);
  assert.equal(passed, false);
  assert.match(readFileSync(logFile, "utf8"), /^honsha verify, on no commit\none\r?\n$/);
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
