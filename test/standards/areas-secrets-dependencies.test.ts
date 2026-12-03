import assert from "node:assert/strict";
import { test } from "node:test";
import { BUDGET } from "../../src/lib/budgets.ts";
import { readStandard } from "../../src/lib/standards.ts";

for (const area of ["secrets", "dependencies"]) {
  const standard = readStandard("area", area);

  test(`the ${area} checklist fits its budget`, () => {
    assert.ok(standard.body.length > 0, `the ${area} body is empty`);
    assert.ok(
      standard.body.length <= BUDGET.areaChars,
      `${area} body is ${standard.body.length} chars, budget ${BUDGET.areaChars}`,
    );
  });

  // `discover` watches every source, so each must be a distinct URL it can fetch.
  test(`the ${area} checklist lists its sources as distinct https URLs`, () => {
    assert.ok(standard.sources.length > 0, `${area} has no sources`);
    for (const source of standard.sources) assert.match(source, /^https:\/\/\S+$/);
    assert.equal(new Set(standard.sources).size, standard.sources.length, "a source is listed twice");
  });
}
