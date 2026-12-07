import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { PLUGIN_ROOT } from "./lib/paths.ts";
import { answeredOn, awaitWord, countFailedAlone, failedAlone } from "./lib/project.ts";
import { commitFile, isolateGit, mustGit, temporaryFolder, temporaryRepository } from "./lib/testing.ts";

isolateGit();

/** Starts the hook as the platform does when the person sends a message. */
function prompt(input: string): { status: number | null; output: string; errors: string } {
  const result = spawnSync(process.execPath, [join(PLUGIN_ROOT, "scripts", "hook-prompt.ts")], {
    input,
    encoding: "utf8",
  });
  return { status: result.status, output: result.stdout, errors: result.stderr };
}

const from = (folder: string): string => JSON.stringify({ cwd: folder, prompt: "go on" });

test("the person's message sets the failed rounds back to none, from any folder of the project, and adds nothing to it", () => {
  const repository = temporaryRepository();
  commitFile(repository, "honsha.json", "{}\n");
  mkdirSync(join(repository, "src"));
  countFailedAlone(repository);
  countFailedAlone(repository);
  assert.equal(countFailedAlone(repository), 3);

  assert.deepEqual(prompt(from(join(repository, "src"))), { status: 0, output: "", errors: "" });
  assert.equal(failedAlone(repository), 0);
  assert.deepEqual(prompt(from(repository)), { status: 0, output: "", errors: "" });
});

test("the person's message is their word on the commit that waited for it, and the platform's own is not", () => {
  const repository = temporaryRepository();
  commitFile(repository, "honsha.json", "{}\n");
  const head = mustGit(repository, "rev-parse", "HEAD");
  // A message that comes before a commit waits is a word on nothing.
  prompt(from(repository));
  assert.equal(answeredOn(repository, head), false);

  awaitWord(repository, head);
  prompt(JSON.stringify({ cwd: repository, prompt: "<task-notification>done</task-notification>" }));
  assert.equal(answeredOn(repository, head), false);
  prompt(from(repository));
  assert.equal(answeredOn(repository, head), true);
  assert.equal(answeredOn(repository, "0".repeat(40)), false);
  // What they answered stands while they write of other things.
  prompt(from(repository));
  assert.equal(answeredOn(repository, head), true);
});

test("a message of the platform's, as the notice that the session's own agent has finished, is not the person's", () => {
  const repository = temporaryRepository();
  commitFile(repository, "honsha.json", "{}\n");
  countFailedAlone(repository);
  const notice = "<task-notification>\n<task-id>a1</task-id>\n<status>completed</status>\n</task-notification>";
  for (const text of [notice, `\n ${notice}`, "<side-sessions-event>x</side-sessions-event>", undefined]) {
    const said = prompt(JSON.stringify({ cwd: repository, prompt: text }));
    assert.deepEqual(said, { status: 0, output: "", errors: "" });
    assert.equal(failedAlone(repository), 1, String(text));
  }
  // What the person writes counts whatever it holds further on.
  prompt(JSON.stringify({ cwd: repository, prompt: "go on: the <task-notification> was wrong" }));
  assert.equal(failedAlone(repository), 0);
});

test("outside a project that has joined it does nothing", () => {
  assert.deepEqual(prompt(from(temporaryRepository())), { status: 0, output: "", errors: "" });
  assert.deepEqual(prompt(from(temporaryFolder())), { status: 0, output: "", errors: "" });
});

test("an input that it cannot read never refuses the person's message", () => {
  const broken = prompt("not json");
  assert.equal(broken.status, 1);
  assert.equal(broken.output, "");
  assert.match(broken.errors, /^honsha: the prompt hook failed/);
});
