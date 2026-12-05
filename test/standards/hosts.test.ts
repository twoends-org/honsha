import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { test } from "node:test";
import { BUDGET } from "../../src/lib/budgets.ts";
import { loadAreaMap } from "../../src/lib/areas.ts";
import { kitPath } from "../../src/lib/paths.ts";
import { readStandard } from "../../src/lib/standards.ts";

const hosts = readdirSync(kitPath("standards", "hosts"))
  .filter((file) => file.endsWith(".md"))
  .map((file) => file.slice(0, -".md".length));

test("Windows has a host file, and the kit's map names it for that platform alone", () => {
  assert.deepEqual(loadAreaMap().hosts, { win32: "windows" });
  assert.ok(hosts.includes("windows"), "standards/hosts/windows.md is missing");
});

for (const host of hosts) {
  const standard = readStandard("host", host);

  test(`the ${host} host body fits its budget`, () => {
    assert.ok(standard.body.length > 0, `${host} body is empty`);
    assert.ok(
      standard.body.length <= BUDGET.hostChars,
      `${host} body is ${standard.body.length} chars, budget ${BUDGET.hostChars}`,
    );
  });

  // `discover` watches every source, so each must be a distinct URL it can fetch.
  test(`${host} lists its sources as distinct https URLs`, () => {
    assert.ok(standard.sources.length > 0, `${host} has no sources`);
    for (const source of standard.sources) assert.match(source, /^https:\/\/\S+$/);
    assert.equal(new Set(standard.sources).size, standard.sources.length, "a source is listed twice");
  });
}
