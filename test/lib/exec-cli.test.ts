import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { internalError } from "../../src/cli.ts";
import { CliError, EXIT } from "../../src/lib/errors.ts";
import { failure, MAX_BUFFER, run, runOk, runShell, runSync } from "../../src/lib/exec.ts";
import { KIT_ROOT } from "../../src/lib/paths.ts";
import { quoted } from "../../src/lib/quoted.ts";
import { makeTempDir } from "../helpers/repo.ts";

const CLI = path.join(KIT_ROOT, "src", "cli.ts");

test("runSync and run return code and output without a shell", async () => {
  const sync = runSync(process.execPath, ["-e", "process.stdout.write('a b'); process.exit(3)"]);
  assert.deepEqual([sync.code, sync.stdout], [3, "a b"]);
  const echoed = await run(process.execPath, ["-e", "process.stdin.pipe(process.stdout)"], { input: "$HOME & ; |" });
  assert.equal(echoed.stdout, "$HOME & ; |");
});

test("arguments reach the program literally", () => {
  const tricky = ["a b", "\"quoted\"", "$(whoami)", "x&y", "%PATH%"];
  const result = runOk(process.execPath, ["-e", "process.stdout.write(JSON.stringify(process.argv.slice(1)))", ...tricky]);
  assert.deepEqual(JSON.parse(result), tricky);
});

test("a missing program and a failing one give clear errors", async () => {
  assert.throws(() => runSync("honsha-no-such-program", []), (error: Error) => error instanceof CliError && /not found/.test(error.message));
  await assert.rejects(run("honsha-no-such-program", []), /not found/);
  assert.throws(() => runOk(process.execPath, ["-e", "console.error('boom'); process.exit(1)"]), /boom/);
});

test("a failing program's error quotes the first line of what it said, without control or invisible characters", () => {
  const script = "process.stderr.write('\\u001b[31mfatal:\\u200B bad\\u0007 thing\\nsecond line'); process.exit(3)";
  // The command line names the script, which spells the second line out: only what the program said is checked.
  const said = (error: unknown): boolean =>
    error instanceof CliError &&
    error.message === `${process.execPath} -e ${script} failed (exit 3): ${quoted("\u001b[31mfatal:​ bad\u0007 thing")}` &&
    !/[\p{Cc}\p{Default_Ignorable_Code_Point}]|second line/u.test(error.message.split("failed (exit 3): ")[1] ?? "");
  assert.throws(() => runOk(process.execPath, ["-e", script]), said);
  const silent = failure("tool run", { code: 4, stdout: "\n", stderr: "", timedOut: false });
  assert.equal(silent.message, "tool run failed (exit 4)");
  const bell = failure("tool run", { code: 4, stdout: "\u0007\n", stderr: "", timedOut: false });
  assert.equal(bell.message, "tool run failed (exit 4): (control or invisible characters removed: 1)");
});

test("an internal error shows its stack, each line without escapes, control or invisible characters", () => {
  const error = new Error("bad \u001b[2Jinput\u0007");
  error.stack = `${error.message}\n    at parse (src/a.ts:1:1)\r\n    at ​main`;
  assert.equal(
    internalError(error),
    "honsha: internal error\nbad input (control or invisible characters removed: 5)\n    at parse (src/a.ts:1:1)\n" +
      "    at main (control or invisible characters removed: 1)\n",
  );
  assert.equal(internalError("plain"), "honsha: internal error\nplain\n");
});

test("a missing working folder is named as such, not as a missing program", async (t) => {
  const missing = path.join(makeTempDir(t), "gone");
  const said = (error: unknown): boolean => error instanceof CliError && error.message === `the working folder is missing: ${missing}`;
  assert.throws(() => runSync(process.execPath, ["-e", ""], { cwd: missing }), said);
  await assert.rejects(run(process.execPath, ["-e", ""], { cwd: missing }), said);
});

test("runShell runs a declared command line, and a timeout stops a program", async () => {
  const shell = await runShell("node -e \"process.stdout.write('ok')\"");
  assert.equal(shell.stdout, "ok");
  const slow = await run(process.execPath, ["-e", "setTimeout(() => {}, 10000)"], { timeoutMs: 200 });
  assert.equal(slow.timedOut, true);
  // A program that exits with 0 on the timeout's signal still timed out (POSIX: Windows cannot catch it).
  const caught = "process.on('SIGTERM', () => process.exit(0)); setTimeout(() => {}, 10000)";
  assert.equal((await run(process.execPath, ["-e", caught], { timeoutMs: 1000 })).timedOut, true);
  const quick = await run(process.execPath, ["-e", "process.exitCode = 3"], { timeoutMs: 60_000 });
  assert.deepEqual([quick.code, quick.timedOut], [3, false]);
});

test("run and runSync end a program that writes past the cap, and fail naming the program and the cap", async () => {
  // Writes without end: the cap ends it; the timeout only keeps a broken cap from hanging the tests.
  const endless = "const chunk = Buffer.alloc(1 << 20, 97); const write = () => process.stdout.write(chunk, write); write()";
  const said = `${process.execPath} was stopped: it wrote more than ${MAX_BUFFER} bytes on one output stream`;
  const capped = run(process.execPath, ["-e", endless], { timeoutMs: 60_000 });
  await assert.rejects(capped, (error) => error instanceof CliError && error.message === said);
  // runSync, the same.
  const stopped = (error: unknown) => error instanceof CliError && error.message === said;
  assert.throws(() => runSync(process.execPath, ["-e", endless], { timeoutMs: 60_000 }), stopped);
});

test("cli: help lists commands, an unknown command is a usage error", () => {
  const help = runSync(process.execPath, [CLI, "help"]);
  assert.equal(help.code, EXIT.ok);
  assert.match(help.stdout, /usage: honsha <command>/);

  const none = runSync(process.execPath, [CLI]);
  assert.equal(none.code, EXIT.usage);

  const unknown = runSync(process.execPath, [CLI, "no-such-command"]);
  assert.equal(unknown.code, EXIT.usage);
  assert.match(unknown.stderr, /unknown command/);

  const traversal = runSync(process.execPath, [CLI, "../cli"]);
  assert.equal(traversal.code, EXIT.usage);
});
