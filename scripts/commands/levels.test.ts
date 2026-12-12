import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { LEVELS, PARTS } from "../lib/levels.ts";
import { PLUGIN_ROOT } from "../lib/paths.ts";
import { temporaryFolder } from "../lib/testing.ts";
import { levels, levelsSet, levelsUnset } from "./levels.ts";

/** What a command says. */
function said(run: (log: (line: string) => void) => void): string {
  const lines: string[] = [];
  run((line) => lines.push(line));
  return lines.join("\n");
}

const quiet = (): void => {};

function written(home: string): unknown {
  return JSON.parse(readFileSync(join(home, "levels.json"), "utf8"));
}

test("the help names the levels and their parts that the commands take, and no other", () => {
  // The usage is written by hand in the cli: a level added or taken away there and not here, or here and not there,
  // would have the help name a level that the commands refuse.
  const result = spawnSync(process.execPath, [join(PLUGIN_ROOT, "scripts", "cli.ts"), "help"], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  const named = result.stdout.split(/\r?\n/).filter((line) => line.startsWith("  honsha levels"));
  assert.deepEqual(named, [
    `  honsha levels set ${LEVELS.join("|")} ${PARTS.join("|")} <name>`,
    `  honsha levels unset ${LEVELS.join("|")} ${PARTS.join("|")}`,
    "  honsha levels",
  ]);
});

test("with nothing written the one level leaves its model and its effort unsaid", () => {
  const home = join(temporaryFolder(), ".honsha");
  const text = said((log) => levels(log, home));
  assert.match(text, /^The levels of the plugin's agents on this machine, by .+\/\.honsha\/levels\.json:$/m);
  // The level of the plugin's agents says the effort that their own files ask for, which is no word of the platform's.
  assert.deepEqual(text.split("\n").slice(1), [
    "strong   model: the session's, effort: the agents' own (`high`)",
    "",
    "The reviewers and the assessors are `strong`.",
  ]);
  assert.ok(!existsSync(home), "saying the levels wrote something");
});

test("a level is given a model and an effort, each on its own, in a folder that the command makes", () => {
  const home = join(temporaryFolder(), ".honsha");
  const set = said((log) => levelsSet("strong", "model", " model-x ", log, home));
  assert.match(set, /^ok {7}the model of `strong` is `model-x` on this machine, by .+\/\.honsha\/levels\.json$/m);
  assert.match(set, /one that it does not take for an agent's model makes the agent's start fail/);
  assert.deepEqual(written(home), { strong: { model: "model-x" } });

  const effort = said((log) => levelsSet("strong", "effort", "high", log, home));
  assert.match(effort, /^ok {7}the effort of `strong` is `high` on this machine/m);
  assert.match(effort, /one that it does not take for an agent's effort makes the agent's start fail/);
  assert.deepEqual(written(home), { strong: { model: "model-x", effort: "high" } });
  assert.match(
    said((log) => levels(log, home)),
    /^strong {3}model: `model-x`, effort: `high`$/m,
  );
});

test("a level leaves a model or an effort unsaid again, and the file goes with the last of them", () => {
  const home = join(temporaryFolder(), ".honsha");
  levelsSet("strong", "model", "model-x", quiet, home);
  levelsSet("strong", "effort", "high", quiet, home);
  assert.equal(
    said((log) => levelsUnset("strong", "model", log, home)),
    "ok       the model of `strong` is the session's on this machine",
  );
  assert.deepEqual(written(home), { strong: { effort: "high" } });
  assert.equal(
    said((log) => levelsUnset("strong", "effort", log, home)),
    "ok       the effort of `strong` is the agents' own (`high`) on this machine",
  );
  assert.ok(!existsSync(join(home, "levels.json")));
  // What was unsaid already is left as it was.
  assert.match(
    said((log) => levelsUnset("strong", "model", log, home)),
    /the model of `strong` is the session's/,
  );
  assert.ok(!existsSync(join(home, "levels.json")));
});

test("a file that holds a level that no agent had says nothing of it, and is written again without it", () => {
  const home = temporaryFolder();
  const held = '{"light": {"effort": "low"}, "standard": {"model": "model-y"}, "strong": {"model": "model-x"}}\n';
  writeFileSync(join(home, "levels.json"), held);
  const text = said((log) => levels(log, home));
  assert.doesNotMatch(text, /^(light|standard) /m);
  assert.match(text, /^strong {3}model: `model-x`, effort: the agents' own \(`high`\)$/m);
  assert.throws(() => levelsSet("light", "effort", "minimal", quiet, home), /"light" is no level/);
  assert.equal(readFileSync(join(home, "levels.json"), "utf8"), held);
  levelsSet("strong", "effort", "high", quiet, home);
  assert.deepEqual(written(home), { strong: { model: "model-x", effort: "high" } });
});

test("what is no level, no part of one, no name, or a file that cannot be read is refused, and nothing is written over", () => {
  const home = temporaryFolder();
  assert.throws(() => levelsSet("best", "model", "model-x", quiet, home), /"best" is no level: the levels are strong$/);
  assert.throws(() => levelsUnset("best", "model", quiet, home), /"best" is no level/);
  // The names of the levels that no agent had are no level either.
  for (const retired of ["light", "standard"]) {
    const refusal = new RegExp(`"${retired}" is no level: the levels are strong$`);
    assert.throws(() => levelsSet(retired, "effort", "low", quiet, home), refusal);
    assert.throws(() => levelsUnset(retired, "effort", quiet, home), refusal);
  }
  assert.throws(
    () => levelsSet("strong", "tools", "all", quiet, home),
    /"tools" is nothing that a level says: a level says model, effort/,
  );
  assert.throws(() => levelsUnset("strong", "tools", quiet, home), /"tools" is nothing that a level says/);
  assert.throws(() => levelsSet("strong", "effort", "  ", quiet, home), /takes the effort's name after it/);
  assert.ok(!existsSync(join(home, "levels.json")));

  writeFileSync(join(home, "levels.json"), "strong = model-x\n");
  assert.throws(() => levelsSet("strong", "model", "model-y", quiet, home), /levels\.json is not JSON/);
  assert.equal(readFileSync(join(home, "levels.json"), "utf8"), "strong = model-x\n");
});
