import assert from "node:assert/strict";
import { test } from "node:test";
import { JUDGING, modelOf, parseModels } from "./models.ts";

test("the file gives levels the names of models, and nothing else", () => {
  assert.deepEqual(parseModels('{"strong": " model-x ", "light": "model-y"}'), { strong: "model-x", light: "model-y" });
  assert.deepEqual(parseModels("{}"), {});
  assert.throws(() => parseModels("strong: model-x"), /models\.json is not JSON/);
  assert.throws(() => parseModels('["model-x"]'), /must hold one JSON object/);
  assert.throws(() => parseModels('{"best": "model-x"}'), /"best" is no level: the levels are light, standard, strong/);
  assert.throws(() => parseModels('{"strong": ""}'), /"strong" must be the name of a model/);
  assert.throws(() => parseModels('{"strong": 5}'), /"strong" must be the name of a model/);
});

test("an agent of the plugin's runs on the model of the level of who judges, and another's on the session's", () => {
  const models = parseModels(`{"${JUDGING}": "model-x", "light": "model-y"}`);
  for (const agent of ["reviewer", "security-reviewer", "security-assessor", "quality-assessor"]) {
    assert.equal(modelOf(`honsha:${agent}`, models), "model-x", agent);
  }
  assert.equal(modelOf("general-purpose", models), null);
  assert.equal(modelOf("other:reviewer", models), null);
  assert.equal(modelOf("honsha:reviewer", { light: "model-y" }), null);
});
