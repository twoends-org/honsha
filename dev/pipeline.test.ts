import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { PLUGIN_ROOT } from "../base/paths.ts";
import { spawnSync } from "../base/programs.ts";

const read = (...path: string[]): string => readFileSync(join(PLUGIN_ROOT, ...path), "utf8").replaceAll("\r\n", "\n");

const jobs = new Map(
  (read(".github", "workflows", "check.yml").split(/^jobs:$/m)[1] ?? "")
    .split(/^(?= {2}[\w-]+:$)/m)
    .slice(1)
    .map((job): [string, string] => [/^ {2}([\w-]+):$/m.exec(job)?.[1] ?? "", job]),
);

test("the checks run on what is to land, and not once more on main, which moves only to a commit that passed them", () => {
  const on = /^on:\n((?: {2}.*\n)+)/m.exec(read(".github", "workflows", "check.yml"))?.[1];
  assert.equal(on, '  push:\n    branches: ["publish/**"]\n  pull_request:\n');
});

test("each file of tests is in one of the parts, whatever their number", () => {
  const part = jobs.get("part") ?? "";
  const numbers = (/^ {8}part: \[(.+)\]$/m.exec(part)?.[1] ?? "").split(", ").map(Number);
  assert.ok(numbers.length > 1);
  assert.deepEqual(
    numbers,
    numbers.map((_, at) => at + 1),
  );
  assert.match(
    part,
    /^ {6}- run: node --test --test-shard=\$\{\{ matrix\.part \}\}\/\$\{\{ strategy\.job-total \}\}$/m,
  );
});

test("the check that a publication waits for runs however the other jobs ended, and passes only where all of them did", () => {
  const { publishChecks } = JSON.parse(read("honsha.json")) as { publishChecks: string[] };
  assert.ok(publishChecks.includes("check"));
  // It answers for the jobs that it waits for: one beside them could fail with nobody told.
  assert.deepEqual([...jobs.keys()], ["part", "check"]);
  const check = jobs.get("check") ?? "";
  assert.match(check, /^ {4}needs: part\n {4}if: always\(\)$/m);
  assert.match(check, /^ {10}PARTS: \$\{\{ needs\.part\.result \}\}$/m);
  const command = /^ {6}- run: (.+)$/m.exec(check)?.[1] ?? "";
  const ends = (PARTS: string): number | null =>
    spawnSync("sh", ["-c", command], { env: { ...process.env, PARTS } }).status;
  assert.deepEqual(["success", "failure", "cancelled", "skipped", ""].map(ends), [0, 1, 1, 1, 1]);
});
