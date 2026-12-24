// The rule on the age of a package's version, which docs/project/conventions.md gives: the file of pnpm's settings holds
// these lines and no other, so that a setting that weakens the rule, or an exception to it, has to be written here too.

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { PLUGIN_ROOT } from "../base/paths.ts";

const SETTINGS = "minimumReleaseAge: 10080\nminimumReleaseAgeStrict: true\nminimumReleaseAgeIgnoreMissingTime: false\n";

test("pnpm refuses a version younger than seven days, with no exception, and no script changes its settings", () => {
  const text = readFileSync(join(PLUGIN_ROOT, "pnpm-workspace.yaml"), "utf8").replaceAll("\r\n", "\n");
  assert.equal(text.replace(/^(?:# [ -~]*\n)+/, ""), SETTINGS);
  assert.deepEqual(
    readdirSync(PLUGIN_ROOT).filter((name) => name.toLowerCase().startsWith(".pnpmfile")),
    [],
  );
});
