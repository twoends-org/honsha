import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { CONTEXT_LIMIT } from "./lib/context.ts";
import { homeFolder, PLUGIN_ROOT } from "./lib/paths.ts";
import { isolateGit, placeHub, removeHub, temporaryFolder, temporaryRepository } from "./lib/testing.ts";

isolateGit();

/** Starts the hook as the platform does: its input on stdin, its context on stdout. */
function startIn(folder: string): { status: number | null; context: string; errors: string } {
  const result = spawnSync(process.execPath, [join(PLUGIN_ROOT, "scripts", "hook-start.ts")], {
    input: JSON.stringify({ cwd: folder, source: "startup" }),
    encoding: "utf8",
  });
  return { status: result.status, context: result.stdout, errors: result.stderr };
}

test("outside a project that has joined it prints nothing", () => {
  const started = startIn(temporaryRepository());
  assert.equal(started.status, 0);
  assert.equal(started.context, "");
  assert.equal(started.errors, "");
});

test("in a project that has joined it gives the context and places the guard", () => {
  const repository = temporaryRepository();
  writeFileSync(join(repository, "honsha.json"), "{}\n");
  const started = startIn(repository);
  assert.equal(started.status, 0);
  assert.match(started.context, /^# Honsha\n/);
  assert.ok(started.context.length <= CONTEXT_LIMIT);
  for (const hook of ["pre-push", "commit-msg"]) assert.ok(existsSync(join(repository, ".git", "hooks", hook)), hook);
});

test("it says which assessments are due, until the project holds a report of each that is current", () => {
  const repository = temporaryRepository();
  writeFileSync(join(repository, "honsha.json"), '{"securityAssessmentDays": 36500, "qualityAssessmentDays": 36500}\n');
  assert.match(
    startIn(repository).context,
    /^- Assessment due: security \(never made\), quality \(never made\)\. Tell the person/m,
  );
  const report = "# Security assessment\n\n- Assessed: 2026-12-06\n- Commit: abcdef1\n";
  mkdirSync(join(repository, "docs", "security"), { recursive: true });
  writeFileSync(join(repository, "docs", "security", "assessment.md"), report);
  assert.match(startIn(repository).context, /^- Assessment due: quality \(never made\)\. Tell the person/m);
  mkdirSync(join(repository, "docs", "quality"), { recursive: true });
  writeFileSync(join(repository, "docs", "quality", "assessment.md"), report.replace("Security", "Quality"));
  assert.doesNotMatch(startIn(repository).context, /assess/i);
});

test("from a folder inside the project it finds the project", () => {
  const repository = temporaryRepository();
  writeFileSync(join(repository, "honsha.json"), '{"defaultBranch": "trunk"}\n');
  mkdirSync(join(repository, "src", "deep"), { recursive: true });
  assert.match(startIn(join(repository, "src", "deep")).context, /never push to `trunk`/);
});

test("it names the cards of the packs that the machine has, and starts all the same where it lacks one or names no hub", () => {
  const repository = temporaryRepository();
  writeFileSync(join(repository, "honsha.json"), '{"packs": ["alpha", "gamma"]}\n');
  placeHub();
  const here = startIn(repository);
  assert.equal(here.status, 0);
  assert.match(here.context, /prints a card: code, security, alpha\.$/m);

  removeHub();
  const nowhere = startIn(repository);
  assert.equal(nowhere.status, 0);
  assert.match(nowhere.context, /prints a card: code, security\.$/m);

  // A file of the hub's that cannot be read keeps no session from its start: `honsha doctor` says what is wrong.
  writeFileSync(join(homeFolder(), "hub.json"), "folder = here\n");
  const wrong = startIn(repository);
  assert.equal(wrong.status, 0);
  assert.equal(wrong.errors, "");
  assert.match(wrong.context, /prints a card: code, security\.$/m);
  removeHub();
});

test("a profile that is wrong is said to the session, which starts all the same", () => {
  const repository = temporaryRepository();
  writeFileSync(join(repository, "honsha.json"), '{"verify": "pnpm test"}\n');
  const started = startIn(repository);
  assert.equal(started.status, 0);
  assert.match(started.context, /profile cannot be read/);
  assert.match(started.context, /"verify" must be a list of commands/);
});

test("a folder with a profile and no repository is said to be so", () => {
  const folder = temporaryFolder();
  writeFileSync(join(folder, "honsha.json"), "{}\n");
  assert.match(startIn(folder).context, /not a git repository/);
});

test("it says that there are lessons where the hub of the machine holds one, and nothing of them where it names none", () => {
  const repository = temporaryRepository();
  writeFileSync(join(repository, "honsha.json"), "{}\n");
  // The project has a topic and no lesson in it: what the context says of lessons is of the hub's.
  mkdirSync(join(repository, "docs", "lessons"), { recursive: true });
  writeFileSync(join(repository, "docs", "lessons", "empty.md"), "# Lessons: empty\n");
  const lesson = "# Lessons: shell\n\n## 2026-12-06\n\n- Symptom: a\n- Cause: b\n- Do: c\n";

  const hub = placeHub();
  assert.doesNotMatch(startIn(repository).context, /lessons/);
  // The machine's lessons, which git does not read there.
  mkdirSync(join(hub, "lessons", "machine"), { recursive: true });
  writeFileSync(join(hub, "lessons", "machine", "shell.md"), lesson);
  assert.match(startIn(repository).context, /^- Earlier work left lessons: /m);
  // The hub's own, which its repository holds.
  rmSync(join(hub, "lessons", "machine"), { recursive: true });
  assert.doesNotMatch(startIn(repository).context, /lessons/);
  writeFileSync(join(hub, "lessons", "shell.md"), lesson);
  assert.match(startIn(repository).context, /^- Earlier work left lessons: /m);

  removeHub();
  const without = startIn(repository);
  assert.match(without.context, /^# Honsha\n/);
  assert.doesNotMatch(without.context, /lessons/);
});
