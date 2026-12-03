import assert from "node:assert/strict";
import { test } from "node:test";
import { parseJsonc, readTopLevelYaml } from "../../../src/commands/verify/settings.ts";

test("top-level YAML scalars are typed and comments are dropped", () => {
  const yaml = readTopLevelYaml(
    [
      "# A comment line",
      "minimumReleaseAge: 10080 # seven days",
      "name: 'a # not a comment'",
      'quoted: "x"',
      "flag: true",
      "nothing: ~",
      "url: https://example.org/#anchor",
      "",
    ].join("\r\n"),
  );
  assert.equal(yaml.get("minimumReleaseAge"), 10080);
  assert.equal(yaml.get("name"), "a # not a comment");
  assert.equal(yaml.get("quoted"), "x");
  assert.equal(yaml.get("flag"), true);
  assert.equal(yaml.get("nothing"), null);
  assert.equal(yaml.get("url"), "https://example.org/#anchor");
});

test("block lists keep each item's comment, at column 0 or indented", () => {
  const yaml = readTopLevelYaml(
    ["first:", "- a@1.0.0 # GHSA-aaaa-bbbb-cccc", "second:", "  - 'b@2.0.0'", "  # between items", "  - c", ""].join("\n"),
  );
  assert.deepEqual(yaml.get("first"), [{ value: "a@1.0.0", comment: "GHSA-aaaa-bbbb-cccc" }]);
  assert.deepEqual(yaml.get("second"), [
    { value: "b@2.0.0", comment: "" },
    { value: "c", comment: "" },
  ]);
});

test("a nested mapping is present but not read, and its own lists stay inside it", () => {
  const yaml = readTopLevelYaml(["catalog:", "  react: 19.0.0", "  list:", "    - x", "after: 1", ""].join("\n"));
  assert.equal(yaml.has("catalog"), true);
  assert.equal(yaml.get("catalog"), undefined);
  assert.equal(yaml.get("after"), 1);
});

test("JSON with comments and trailing commas parses; strings are left alone", () => {
  const value = parseJsonc(`{
    // the type checker
    "compilerOptions": { "strict": true, /* inline */ "paths": { "x": ["//not-a-comment", "a,}\\"/*"], }, },
    "last": 1, // after a trailing comma
  }`);
  assert.deepEqual(value, { compilerOptions: { strict: true, paths: { x: ["//not-a-comment", 'a,}"/*'] } }, last: 1 });
});
