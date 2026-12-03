import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { checkConfigs, loadRuleset, type Ruleset } from "../../../src/commands/verify/ruleset.ts";
import { EXIT } from "../../../src/lib/errors.ts";
import { makeRepo, makeTempDir } from "../../helpers/repo.ts";
import { makeKitFiles, RULESET } from "./fixtures.ts";

test("a rule set loads for its stack with its lint config as an absolute path", (t) => {
  const kit = makeTempDir(t);
  makeKitFiles(kit);
  const ruleset = loadRuleset(kit, "typescript");
  assert.ok(ruleset);
  assert.equal(ruleset.stack, "typescript");
  assert.equal(ruleset.lint?.config, path.join(kit, "rulesets", "typescript", "lint.json"));
  assert.equal(ruleset.required.length, 2);
  assert.equal(loadRuleset(kit, "swift"), undefined);
});

test("a malformed rule set is the kit's own bug", (t) => {
  const kit = makeTempDir(t);
  makeKitFiles(kit);
  const file = path.join(kit, "rulesets", "typescript", "ruleset.json");
  const malformed = [
    { lint: { ...RULESET.lint, packages: ["linter@^1.2.3"] } },
    { lint: { ...RULESET.lint, config: "../outside.json" } },
    { required: [{ file: "a.json", path: "x", equals: 1, atLeast: 2 }] },
    { required: [{ file: "../b.json", path: "y", equals: 1 }] },
    { required: [{ file: "c.json", path: "z", atLeast: "3" }] },
    { required: [{ file: "d.toml", path: "z", equals: 1 }] },
  ];
  for (const value of malformed) {
    writeFileSync(file, JSON.stringify(value));
    assert.throws(
      () => loadRuleset(kit, "typescript"),
      (error: Error & { code?: number }) => error.code === EXIT.internal && error.message.includes(file),
      JSON.stringify(value),
    );
  }
});

test("the required settings pass when the project's configs hold them", (t) => {
  const repo = makeRepo(t, {
    "tsconfig.json": '{\n  // strict on\n  "compilerOptions": { "strict": true, },\n}\n',
    "pnpm-workspace.yaml": "minimumReleaseAge: 20160\n",
  });
  const result = checkConfigs(repo.dir, [kitRuleset(t)]);
  assert.equal(result.status, "ok", result.details.join("\n"));
});

test("each missing or weaker setting is named with what was found", (t) => {
  const repo = makeRepo(t, { "pnpm-workspace.yaml": "minimumReleaseAge: 1440\n" });
  const result = checkConfigs(repo.dir, [kitRuleset(t)]);
  assert.equal(result.status, "failed");
  assert.deepEqual(result.details, [
    "tsconfig.json is missing: it must set compilerOptions.strict to true",
    "pnpm-workspace.yaml: minimumReleaseAge must be at least 10080 (found 1440)",
  ]);

  repo.write({ "tsconfig.json": '{ "compilerOptions": {} }', "pnpm-workspace.yaml": "packages: []\n" });
  const again = checkConfigs(repo.dir, [kitRuleset(t)]);
  assert.deepEqual(again.details, [
    "tsconfig.json: compilerOptions.strict must be true (not set)",
    "pnpm-workspace.yaml: minimumReleaseAge must be at least 10080 (not set)",
  ]);
});

test("an unreadable config is reported without its content", (t) => {
  const repo = makeRepo(t, { "tsconfig.json": '{ "token": not-a-real-token }', "pnpm-workspace.yaml": "minimumReleaseAge: 10080\n" });
  const result = checkConfigs(repo.dir, [kitRuleset(t)]);
  assert.equal(result.status, "failed");
  assert.deepEqual(result.details, ["tsconfig.json cannot be read or parsed"]);
});

function kitRuleset(t: TestContext): Ruleset {
  const kit = makeTempDir(t);
  makeKitFiles(kit);
  const ruleset = loadRuleset(kit, "typescript");
  assert.ok(ruleset);
  return ruleset;
}
