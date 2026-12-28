import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { hanging, until } from "../../base/commands-testing.ts";
import { PLUGIN_ROOT } from "../../base/paths.ts";
import { isThere, spawn } from "../../base/programs.ts";
import { projectAt } from "../../base/project.ts";
import { commitFile, isolateGit } from "../../base/testing.ts";
import { plainProject } from "./plain-testing.ts";
import { capture, keep } from "./review-testing.ts";
import { review, reviewAsk, reviewRecord } from "./rounds.ts";

isolateGit();

test("once a reviewer failed the round, the checks that run beside it have ended before the change is corrected", async () => {
  const { command, file } = hanging();
  const { repository } = plainProject({ verify: [command] });
  capture((log) => reviewAsk(projectAt(repository), log, "Greet.\n\n1. It greets."));
  commitFile(repository, "src.txt", "one\n");
  capture((log) => review(repository, log));
  const words = [join(PLUGIN_ROOT, "base", "start.mjs"), "cli", "review", "checks"];
  const checks = spawn(process.execPath, words, { cwd: repository, stdio: ["ignore", "pipe", "ignore"] });
  let said = "";
  checks.stdout.on("data", (data) => (said += String(data)));
  await until(() => existsSync(file), "the checks did not start");
  const pid = Number(readFileSync(file, "utf8"));

  keep(repository, "reviewer", "fail");
  const shown = capture((log) => reviewRecord(repository, log));
  assert.ok(!isThere(pid), "a check goes on");
  assert.doesNotMatch(shown, /still running/);
  assert.match(shown, /^Round 1 failed\. Correct in one go/m);
  await until(() => checks.exitCode !== null, "`honsha review checks` goes on");
  assert.equal(checks.exitCode, 0);
  assert.match(said, /^Round 1 failed by what its reviewers found, so its checks were stopped/m);
});
