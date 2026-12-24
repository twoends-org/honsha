// The line that a run of `pnpm evals` ends with: the day, the commit of the plugin that the cases ran on, and what the
// run's report says of them. A work's Outcome quotes it, so that which trials ran, and on what, is read and not
// remembered. It is a module of its own so that a test can import it: `dev/evals.ts` starts `claude` as it loads. It
// belongs to the work on the plugin: no project that uses the plugin runs it.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isObject } from "../base/json.ts";

/** The version of the report's form that this reads: another may name the same things otherwise. */
const SCHEMA = 1;

/** The file of a run's report, in the folder that `claude plugin eval` names by the time of the run. */
const REPORT = "aggregate-result.json";

const RECORD = "evals    ";
const NO_RECORD = `${RECORD}no record: `;

/** Whether a line is a run's record, and not the reason why there is none. */
export function isRecord(line: string): boolean {
  return line.startsWith(RECORD) && !line.startsWith(NO_RECORD);
}

const lacks = (field: string): string => `${NO_RECORD}the report gives no \`${field}\``;

const isCount = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0;

/**
 * How many times each case ran in each of its arms, as the report lists the runs, or the field that it does not give.
 * The runs are counted and `runsPerCase` is not taken at its word: a report may list more of them than that.
 */
function runsOf(cases: unknown, both: boolean): number[] | string {
  if (!Array.isArray(cases) || cases.length === 0) return "cases";
  const runs: number[] = [];
  for (const each of cases as unknown[]) {
    if (!isObject(each) || !isCount(each.runsPerCase)) return "cases[].runsPerCase";
    const arms = each.arms;
    if (!isObject(arms) || !Array.isArray(arms.with)) return "cases[].arms";
    runs.push(arms.with.length);
    if (!both) continue;
    if (!Array.isArray(arms.without)) return "cases[].arms";
    runs.push(arms.without.length);
  }
  return runs;
}

/**
 * The record of a run, from its report as `claude plugin eval` writes it, the commit of the plugin and whether the
 * folder held changes not committed when the run started. A report that is not in the form that this reads gives the
 * reason in place of a record: a line that says less than the run did would be quoted as if it said all.
 */
export function recordLine(report: unknown, commit: string, changed: boolean): string {
  if (!isObject(report)) return `${NO_RECORD}the report is no object`;
  const { schemaVersion, startedAt, partial, suite, cases, aggregates } = report;
  if (typeof schemaVersion !== "number") return lacks("schemaVersion");
  if (schemaVersion !== SCHEMA) return `${NO_RECORD}the report's schema is ${schemaVersion}, and this reads ${SCHEMA}`;
  if (typeof startedAt !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(startedAt)) return lacks("startedAt");
  if (typeof partial !== "boolean") return lacks("partial");
  if (!isObject(suite) || typeof suite.ablation !== "string") return lacks("suite.ablation");
  const both = suite.ablation !== "none";
  const runs = runsOf(cases, both);
  if (typeof runs === "string") return lacks(runs);
  if (!isObject(aggregates) || !isCount(aggregates.casesTotal)) return lacks("aggregates.casesTotal");
  if (!isCount(aggregates.casesPassed)) return lacks("aggregates.casesPassed");

  const [least, most] = [Math.min(...runs), Math.max(...runs)];
  const each = `${least === most ? most : `${least} to ${most}`} run${most === 1 ? "" : "s"} each`;
  const total = aggregates.casesTotal;
  const only = typeof suite.caseFilter === "string" && suite.caseFilter !== "" ? suite.caseFilter : null;
  return (
    `${RECORD}${startedAt.slice(0, 10)}, commit ${commit}${changed ? " with changes not committed" : ""}: ` +
    `${aggregates.casesPassed} of ${total} case${total === 1 ? "" : "s"} passed, ${each}, ` +
    `${both ? "with and without the plugin" : "with the plugin alone"}` +
    `${only === null ? "" : `, of the case ${only} alone`}${partial ? ", and the run did not end" : ""}`
  );
}

/**
 * The record of the run whose report is in `results`, the folder that holds one folder for the run. Where that one
 * folder, its report or the JSON in it is not there, the line says so.
 */
export function recordOfRun(results: string, commit: string, changed: boolean): string {
  const runs = existsSync(results)
    ? readdirSync(results, { withFileTypes: true }).filter((entry) => entry.isDirectory())
    : [];
  const [run] = runs;
  if (run === undefined || runs.length > 1) {
    return `${NO_RECORD}${runs.length === 0 ? "the run left no report" : `${runs.length} runs left a report, and one is read`}`;
  }
  const file = join(results, run.name, REPORT);
  if (!existsSync(file)) return `${NO_RECORD}the run left no ${REPORT}`;
  let report: unknown;
  try {
    report = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return `${NO_RECORD}the report is not JSON`;
  }
  return recordLine(report, commit, changed);
}
