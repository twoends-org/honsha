import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { temporaryFolder } from "../lib/testing.ts";
import { models, modelsSet, modelsUnset } from "./models.ts";

/** What a command says. */
function said(run: (log: (line: string) => void) => void): string {
  const lines: string[] = [];
  run((line) => lines.push(line));
  return lines.join("\n");
}

test("with nothing written every level is the session's model", () => {
  const home = join(temporaryFolder(), ".honsha");
  const text = said((log) => models(log, home));
  assert.match(text, /^The models of the plugin's agents on this machine, by .+\/\.honsha\/models\.json:$/m);
  assert.match(text, /^light {4}the session's model\nstandard the session's model\nstrong {3}the session's model$/m);
  assert.match(text, /^The reviewers and the assessors are `strong`\.$/m);
  assert.ok(!existsSync(home), "saying the models wrote something");
});

test("a level is given a model, in a folder that the command makes, and the other levels keep theirs", () => {
  const home = join(temporaryFolder(), ".honsha");
  const set = said((log) => modelsSet("strong", " model-x ", log, home));
  assert.match(set, /^ok {7}`strong` is `model-x` on this machine, by .+\/\.honsha\/models\.json$/m);
  assert.match(set, /one that it does not take for an agent's model makes the agent's start fail/);
  modelsSet("light", "model-y", () => {}, home);
  assert.deepEqual(JSON.parse(readFileSync(join(home, "models.json"), "utf8")), {
    strong: "model-x",
    light: "model-y",
  });
  assert.match(
    said((log) => models(log, home)),
    /^light {4}`model-y`\nstandard the session's model\nstrong {3}`model-x`$/m,
  );
});

test("a level goes back to the session's model, and the file goes with the last one", () => {
  const home = join(temporaryFolder(), ".honsha");
  modelsSet("strong", "model-x", () => {}, home);
  modelsSet("light", "model-y", () => {}, home);
  assert.equal(
    said((log) => modelsUnset("strong", log, home)),
    "ok       `strong` is the session's model on this machine",
  );
  assert.deepEqual(JSON.parse(readFileSync(join(home, "models.json"), "utf8")), { light: "model-y" });
  modelsUnset("light", () => {}, home);
  assert.ok(!existsSync(join(home, "models.json")));
  // A level that had no model is left as it was.
  assert.match(
    said((log) => modelsUnset("standard", log, home)),
    /`standard` is the session's model/,
  );
});

test("what is no level, no model, or a file that cannot be read is refused, and nothing is written over", () => {
  const home = temporaryFolder();
  assert.throws(() => modelsSet("best", "model-x", () => {}, home), /"best" is no level: the levels are light, /);
  assert.throws(() => modelsUnset("best", () => {}, home), /"best" is no level/);
  assert.throws(() => modelsSet("strong", "  ", () => {}, home), /takes the name of a model after the level/);
  assert.ok(!existsSync(join(home, "models.json")));

  writeFileSync(join(home, "models.json"), "strong = model-x\n");
  assert.throws(() => modelsSet("strong", "model-y", () => {}, home), /models\.json is not JSON/);
  assert.equal(readFileSync(join(home, "models.json"), "utf8"), "strong = model-x\n");
});
