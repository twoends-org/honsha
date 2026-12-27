// Holds the file of pnpm's settings to these lines and no other: what weakens the rule on the age of a version
// (docs/project/conventions.md), or makes an exception to it, has to be written here too.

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
