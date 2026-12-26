import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { runInShell } from "../../base/commands.ts";
import { isolateGit, temporaryFolder, temporaryRepository } from "../../base/testing.ts";
import { PASSES, run } from "./run-testing.ts";

isolateGit();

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
