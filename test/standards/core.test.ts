import assert from "node:assert/strict";
import { test } from "node:test";
import { BUDGET } from "../../src/lib/budgets.ts";
import { readStandard } from "../../src/lib/standards.ts";

const core = readStandard("core");

test("the core body fits its budget", () => {
  assert.ok(core.body.length > 0, "the core body is empty");
  assert.ok(
    core.body.length <= BUDGET.coreChars,
    `core body is ${core.body.length} chars, budget ${BUDGET.coreChars}`,
  );
});

// `discover` watches every source, so each must be a distinct URL it can fetch.
test("core lists its sources as distinct https URLs", () => {
  assert.ok(core.sources.length > 0, "core has no sources");
  for (const source of core.sources) assert.match(source, /^https:\/\/\S+$/);
  assert.equal(new Set(core.sources).size, core.sources.length, "a source is listed twice");
});
