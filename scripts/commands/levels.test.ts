import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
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

test("with nothing written every level leaves its model and its effort unsaid", () => {
  const home = join(temporaryFolder(), ".honsha");
  const text = said((log) => levels(log, home));
  assert.match(text, /^The levels of the plugin's agents on this machine, by .+\/\.honsha\/levels\.json:$/m);
  const unsaid = "model: the session's, effort: the platform's own";
  // The level of the plugin's agents says the effort that their own files ask for, which is no word of the platform's.
  const judging = "model: the session's, effort: the agents' own (`high`)";
  assert.ok(text.includes(`light    ${unsaid}\nstandard ${unsaid}\nstrong   ${judging}\n`), text);
  assert.match(text, /^The reviewers and the assessors are `strong`\.$/m);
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
  levelsSet("light", "effort", "low", quiet, home);
  assert.deepEqual(written(home), { strong: { model: "model-x", effort: "high" }, light: { effort: "low" } });
  const text = said((log) => levels(log, home));
  assert.match(text, /^light {4}model: the session's, effort: `low`$/m);
  assert.match(text, /^strong {3}model: `model-x`, effort: `high`$/m);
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
  levelsSet("light", "effort", "low", quiet, home);
  assert.equal(
    said((log) => levelsUnset("light", "effort", log, home)),
    "ok       the effort of `light` is the platform's own on this machine",
  );
  assert.ok(!existsSync(join(home, "levels.json")));
  // What was unsaid already is left as it was.
  assert.match(
    said((log) => levelsUnset("standard", "model", log, home)),
    /the model of `standard` is the session's/,
  );
});

test("what is no level, no part of one, no name, or a file that cannot be read is refused, and nothing is written over", () => {
  const home = temporaryFolder();
  assert.throws(() => levelsSet("best", "model", "model-x", quiet, home), /"best" is no level: the levels are light, /);
  assert.throws(() => levelsUnset("best", "model", quiet, home), /"best" is no level/);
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
