import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { PLUGIN_ROOT } from "./paths.ts";
import { spawnSync } from "./programs.ts";
import { isolateGit, joinedProject, temporaryFolder } from "./testing.ts";

isolateGit();

const cli = (folder: string, ...args: string[]) =>
  spawnSync(process.execPath, [join(PLUGIN_ROOT, "base", "cli.ts"), ...args], { cwd: folder, encoding: "utf8" });

const ODD = "one\u001b[2K\u202etwo";
const SHOWN = String.raw`one\u001b[2K\u202etwo`;

test("no control character reaches a terminal: not by a command's lines, nor by its error, nor by words that are no command", () => {
  const { stdout } = cli(joinedProject(), "lesson", "find", ODD);
  assert.ok(stdout.startsWith(`No lesson holds any of: ${SHOWN}. `), stdout);
  const { stderr: refused } = cli(temporaryFolder(), "work", "clear", ODD);
  assert.equal(refused, `honsha: \`honsha work clear\` takes nothing after it, and has no option: "${SHOWN}"\n`);
  const { stderr: unknown } = cli(temporaryFolder(), ODD);
  assert.ok(unknown.startsWith(`honsha: "${SHOWN}" is not a command.\nUsage:\n`), unknown);
});
