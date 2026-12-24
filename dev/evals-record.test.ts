import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { isRecord, recordLine, recordOfRun } from "./evals-record.ts";
import { temporaryFolder } from "../base/testing.ts";

const COMMIT = "6194d42abcde";

interface Shape {
  runs?: number;
  runsPerCase?: number;
  ablation?: string;
  caseFilter?: string | null;
  partial?: boolean;
}

/** A report in the form that `claude plugin eval` writes, of six cases that passed, with what a test gives of its own. */
function report({ runs = 1, runsPerCase = runs, ablation = "none", caseFilter, partial = false }: Shape = {}): {
  [key: string]: unknown;
  cases: { name: string; runsPerCase: number; arms: Record<string, unknown[]> }[];
} {
  const arm = (): unknown[] => Array.from({ length: runs }, () => ({ passed: true }));
  return {
    schemaVersion: 1,
    startedAt: "2026-12-10T21:03:16.106Z",
    partial,
    suite: { ablation, ...(caseFilter === undefined ? {} : { caseFilter }) },
    cases: Array.from({ length: 6 }, (_, index) => ({
      name: `case-${index + 1}`,
      runsPerCase,
      arms: { with: arm(), ...(ablation === "none" ? {} : { without: arm() }) },
    })),
    aggregates: { casesTotal: 6, casesPassed: 6 },
  };
}

const WHOLE = `evals    2026-12-10, commit ${COMMIT}: 6 of 6 cases passed, 1 run each, with the plugin alone`;

test("a run's record names the day, the commit and what passed, in one line", () => {
  assert.equal(recordLine(report(), COMMIT, false), WHOLE);
  assert.ok(isRecord(WHOLE));
  // A filter that is null or empty is a whole run, as one that is not there.
  assert.equal(recordLine(report({ caseFilter: null }), COMMIT, false), WHOLE);
  assert.equal(recordLine(report({ caseFilter: "" }), COMMIT, false), WHOLE);
});

test("the record says what the run was not: on changes not committed, of both arms, of one case, cut short", () => {
  assert.equal(
    recordLine(report(), COMMIT, true),
    `evals    2026-12-10, commit ${COMMIT} with changes not committed: 6 of 6 cases passed, 1 run each, with the plugin alone`,
  );
  assert.equal(
    recordLine(report({ ablation: "plugin", runs: 3 }), COMMIT, false),
    `evals    2026-12-10, commit ${COMMIT}: 6 of 6 cases passed, 3 runs each, with and without the plugin`,
  );
  assert.equal(
    recordLine(report({ caseFilter: "lane-first" }), COMMIT, false),
    `${WHOLE}, of the case lane-first alone`,
  );
  assert.equal(recordLine(report({ partial: true }), COMMIT, false), `${WHOLE}, and the run did not end`);
  assert.equal(
    recordLine(report({ ablation: "plugin", caseFilter: "lane-first", partial: true }), COMMIT, true),
    `evals    2026-12-10, commit ${COMMIT} with changes not committed: 6 of 6 cases passed, 1 run each, with and without the plugin, of the case lane-first alone, and the run did not end`,
  );
});

test("the runs are counted as the report lists them, whatever it says that a case runs, and a range where they differ", () => {
  assert.equal(
    recordLine(report({ runs: 4, runsPerCase: 3 }), COMMIT, false),
    `evals    2026-12-10, commit ${COMMIT}: 6 of 6 cases passed, 4 runs each, with the plugin alone`,
  );
  const uneven = report({ runs: 3 });
  uneven.cases[0]?.arms.with?.splice(1);
  assert.equal(
    recordLine(uneven, COMMIT, false),
    `evals    2026-12-10, commit ${COMMIT}: 6 of 6 cases passed, 1 to 3 runs each, with the plugin alone`,
  );
  // One case is one case.
  const one = { ...report(), aggregates: { casesTotal: 1, casesPassed: 0 } };
  assert.match(recordLine(one, COMMIT, false), /: 0 of 1 case passed, /);
});

test("a report that lacks what the record reads gives no record, and says what is missing", () => {
  const without = (field: string): unknown =>
    Object.fromEntries(Object.entries(report()).filter(([key]) => key !== field));
  const missing: [unknown, string][] = [
    [without("aggregates"), "the report gives no `aggregates.casesTotal`"],
    [{ ...report(), aggregates: { casesTotal: 6 } }, "the report gives no `aggregates.casesPassed`"],
    [without("startedAt"), "the report gives no `startedAt`"],
    [without("partial"), "the report gives no `partial`"],
    [{ ...report(), suite: {} }, "the report gives no `suite.ablation`"],
    [without("cases"), "the report gives no `cases`"],
    [{ ...report(), cases: [{ arms: { with: [] } }] }, "the report gives no `cases[].runsPerCase`"],
    [{ ...report(), cases: [{ runsPerCase: 1 }] }, "the report gives no `cases[].arms`"],
    // A run of both arms lists the runs of each.
    [{ ...report(), suite: { ablation: "plugin" } }, "the report gives no `cases[].arms`"],
    [without("schemaVersion"), "the report gives no `schemaVersion`"],
    [{ ...report(), schemaVersion: 2 }, "the report's schema is 2, and this reads 1"],
    [[], "the report is no object"],
    [null, "the report is no object"],
  ];
  for (const [given, said] of missing) {
    const line = recordLine(given, COMMIT, false);
    assert.equal(line, `evals    no record: ${said}`);
    assert.equal(isRecord(line), false);
  }
});

test("the record is read from the one folder that the run left, and a run that left none has no record", () => {
  const results = join(temporaryFolder(), "results");
  assert.equal(recordOfRun(results, COMMIT, false), "evals    no record: the run left no report");
  const run = join(results, "2026-12-10T21-03-16-106Z");
  mkdirSync(run, { recursive: true });
  assert.equal(recordOfRun(results, COMMIT, false), "evals    no record: the run left no aggregate-result.json");
  writeFileSync(join(run, "aggregate-result.json"), '{"schemaVersion": 1,');
  assert.equal(recordOfRun(results, COMMIT, false), "evals    no record: the report is not JSON");
  writeFileSync(join(run, "aggregate-result.json"), JSON.stringify(report()));
  // A file beside the run's folder, as the record itself, is no run.
  writeFileSync(join(results, "record.txt"), "an earlier line\n");
  assert.equal(recordOfRun(results, COMMIT, false), WHOLE);
  mkdirSync(join(results, "2026-12-11T08-00-00-000Z"));
  assert.equal(recordOfRun(results, COMMIT, false), "evals    no record: 2 runs left a report, and one is read");
});
