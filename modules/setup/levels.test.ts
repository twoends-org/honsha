import assert from "node:assert/strict";
import { spawnSync } from "../../base/programs.ts";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { PLUGIN_ROOT } from "../../base/paths.ts";
import { isolateGit, joinedProject, temporaryFolder } from "../../base/testing.ts";
import { levels } from "./levels.ts";

isolateGit();

/** The lines that the command says in this folder. */
function said(folder: string): string[] {
  const lines: string[] = [];
  levels(folder, (line) => lines.push(line));
  return lines;
}

/** Runs `honsha` with these words in this folder, on a machine whose home is the other one. */
function honsha(folder: string, home: string, ...words: string[]): { status: number | null; out: string; err: string } {
  const result = spawnSync(process.execPath, [join(PLUGIN_ROOT, "base", "cli.ts"), ...words], {
    cwd: folder,
    encoding: "utf8",
    env: { ...process.env, HOME: home, USERPROFILE: home },
  });
  return { status: result.status, out: result.stdout, err: result.stderr };
}

const DEFAULTS = [
  "plan     model: that of the session that starts it, effort: `high`",
  "code     model: that of the session that starts it, effort: `high`",
  "review   model: that of the session that starts it, effort: `xhigh`",
];

test("a project whose profile says nothing has the defaults, each activity on a line of its own", () => {
  const project = joinedProject();
  const lines = said(project);
  assert.deepEqual(lines.slice(1, 4), DEFAULTS);
  for (const activity of ["plan", "code", "review"])
    assert.equal(lines.filter((line) => line.startsWith(`${activity} `)).length, 1, activity);
  // It is the project's from any folder of it.
  mkdirSync(join(project, "deep", "er"), { recursive: true });
  assert.deepEqual(said(join(project, "deep", "er")), lines);
});

test("what the profile says of an activity is said, and the default of what it leaves unsaid", () => {
  const project = joinedProject({
    activities: { plan: { model: "model-x" }, review: { model: "modely", effort: "max" } },
  });
  assert.deepEqual(said(project).slice(1, 4), [
    "plan     model: `model-x`, effort: `high`",
    "code     model: that of the session that starts it, effort: `high`",
    "review   model: `modely`, effort: `max`",
  ]);
});

test("outside a project there is nothing to say, and the command fails", () => {
  assert.throws(() => said(temporaryFolder()), /^Error: no honsha\.json at or above /);
});

test("no command sets a level, and a file of the levels left on the machine changes nothing", () => {
  const home = temporaryFolder();
  mkdirSync(join(home, ".honsha"));
  writeFileSync(join(home, ".honsha", "levels.json"), '{"strong": {"model": "model-x", "effort": "low"}}\n');
  const project = joinedProject();
  const shown = honsha(project, home, "levels");
  assert.equal(shown.status, 0, shown.err);
  assert.deepEqual(shown.out.split(/\r?\n/).slice(1, 4), DEFAULTS);
  for (const words of [
    ["set", "strong", "effort", "high"],
    ["unset", "strong", "effort"],
  ]) {
    const refused = honsha(project, home, "levels", ...words);
    assert.equal(refused.status, 1);
    assert.match(refused.err, /Unexpected argument '(?:un)?set'/);
  }
  const help = honsha(project, home, "help").out.split(/\r?\n/);
  assert.deepEqual(
    help.filter((line) => line.startsWith("  honsha levels")),
    ["  honsha levels [--json]"],
  );
});

// Other programs read this form: docs/programs.md names it.
test("with `--json` it says one object: the model of an activity, null where the profile names none, and its effort", () => {
  const project = joinedProject({ activities: { review: { model: "modely", effort: "max" } } });
  const { out, status } = honsha(project, temporaryFolder(), "levels", "--json");
  assert.equal(status, 0);
  assert.deepEqual(JSON.parse(out), {
    root: project.replaceAll("\\", "/"),
    plan: { model: null, effort: "high" },
    code: { model: null, effort: "high" },
    review: { model: "modely", effort: "max" },
  });
});
