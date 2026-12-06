import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultProfile, parseProfile } from "./profile.ts";

test("an empty profile takes every default, so that a new key breaks no project", () => {
  assert.deepEqual(parseProfile("{}"), defaultProfile());
});

test("a key that is given replaces its default and leaves the others", () => {
  const profile = parseProfile('{"language": "it", "verify": ["pnpm test"]}');
  assert.equal(profile.language, "it");
  assert.deepEqual(profile.verify, ["pnpm test"]);
  assert.equal(profile.defaultBranch, "main");
});

test("an unknown key is refused by its name", () => {
  assert.throws(() => parseProfile('{"defaultbranch": "main"}'), /"defaultbranch" is not a key of the profile/);
});

test("every wrong value is named in one error", () => {
  const wrong =
    '{"language": "Italian", "provider": "gitlab", "verify": "pnpm test", "securityAssessmentDays": 0, "qualityAssessmentDays": 1.5}';
  assert.throws(
    () => parseProfile(wrong),
    (error: Error) => {
      for (const key of ["language", "provider", "verify", "securityAssessmentDays", "qualityAssessmentDays"]) {
        assert.match(error.message, new RegExp(`"${key}" must be`));
      }
      return true;
    },
  );
});

test("a list holds no empty entry", () => {
  assert.throws(() => parseProfile('{"sensitivePaths": ["src/auth", " "]}'), /"sensitivePaths" must be/);
});

test("a repository is public only where its profile says so, with true or false", () => {
  assert.equal(parseProfile("{}").public, false);
  assert.equal(parseProfile('{"public": true}').public, true);
  assert.throws(() => parseProfile('{"public": "yes"}'), /"public" must be true or false/);
});

test("the measures of a work's lines are asked for by the profile, and by none where it says nothing", () => {
  const none = parseProfile("{}");
  assert.equal(none.coverageReport, "");
  assert.equal(none.coverageMinimum, 90);
  assert.deepEqual(none.duplicates, []);
  // The profile that `honsha init` writes holds every key at its default.
  assert.deepEqual(parseProfile(JSON.stringify(defaultProfile())), defaultProfile());
  const asked = parseProfile(
    '{"coverageReport": "coverage/lcov.info", "coverageMinimum": 82.5, "duplicates": ["src"]}',
  );
  assert.equal(asked.coverageReport, "coverage/lcov.info");
  assert.equal(asked.coverageMinimum, 82.5);
  assert.deepEqual(asked.duplicates, ["src"]);
});

test("a report and the places read for duplicates stay inside the repository, and the minimum is a share of a hundred", () => {
  for (const path of ["../lcov.info", "coverage/../../lcov.info", "/tmp/lcov.info", "C:\\lcov.info", " "]) {
    assert.throws(() => parseProfile(JSON.stringify({ coverageReport: path })), /"coverageReport" must be/, path);
    assert.throws(() => parseProfile(JSON.stringify({ duplicates: ["src", path] })), /"duplicates" must be/, path);
  }
  assert.throws(() => parseProfile('{"duplicates": "src"}'), /"duplicates" must be a list of paths/);
  for (const minimum of [0, -1, 101, "90"]) {
    assert.throws(() => parseProfile(JSON.stringify({ coverageMinimum: minimum })), /"coverageMinimum" must be/);
  }
});

test("what is not one JSON object is refused", () => {
  assert.throws(() => parseProfile("{"), /is not valid JSON/);
  assert.throws(() => parseProfile("[]"), /must hold one JSON object/);
  assert.throws(() => parseProfile("null"), /must hold one JSON object/);
});

test("a key of every object is no key of the profile", () => {
  assert.throws(() => parseProfile('{"toString": "x"}'), /"toString" is not a key/);
});

test("the packs are among those that the plugin has", () => {
  assert.deepEqual(parseProfile('{"packs": ["typescript", "node"]}').packs, ["typescript", "node"]);
  assert.deepEqual(parseProfile("{}").packs, []);
  assert.throws(() => parseProfile('{"packs": ["python"]}'), /"packs" must be a list of packs, among node, typescript/);
  assert.throws(() => parseProfile('{"packs": "node"}'), /"packs" must be/);
});
