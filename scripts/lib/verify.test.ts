import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { commitFile, isolateGit, mustGit, temporaryFolder, temporaryRepository } from "./testing.ts";
import { runVerify } from "./verify.ts";

isolateGit();

const PASSES = 'node -e "console.log(123456)"';
const FAILS = 'node -e "console.log(654321); process.exit(3)"';

function run(root: string, commands: string[]) {
  const lines: string[] = [];
  return { ...runVerify(root, commands, (line) => lines.push(line)), lines };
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
  assert.throws(() => run(temporaryRepository(), []), /no command that checks the project is set/);
  assert.throws(() => run(temporaryFolder(), [PASSES]), /is not a git repository/);
});
