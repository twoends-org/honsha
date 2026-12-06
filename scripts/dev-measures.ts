// `pnpm measures [base]`: holds the plugin's own code to what the plugin asks of a project's work, by the same
// reading of the same report: the tests run 90 in a hundred of its lines, and no row of lines is written twice. With
// a base, a branch or a commit, it reads the lines added since; without one, every line. It reads the coverage
// report that `pnpm test` writes. It belongs to the work on the plugin: no project that uses the plugin runs it.

import { resolve } from "node:path";
import {
  asRanges,
  coverageOfChange,
  coverageReaches,
  duplicateLine,
  findDuplicates,
  percentRun,
  type Lines,
} from "./lib/changed.ts";
import { linesAdded, readCoverage, trackedTexts } from "./commands/measures.ts";

const plugin = resolve(import.meta.dirname, "..");
const REPORT = "lcov.info";
const MINIMUM = 90;
const CODE = ["scripts"];

const base = process.argv[2];
const coverage = readCoverage(plugin, REPORT);
if (coverage === null) throw new Error(`${REPORT} is missing: \`pnpm test\` writes it`);
const every: Lines = new Map([...coverage].map(([file, lines]) => [file, new Set(lines.keys())]));
const read = base === undefined ? every : linesAdded(plugin, base);
const which = base === undefined ? "lines" : `lines added since ${base}`;

const found = coverageOfChange(read, coverage);
const reached = coverageReaches(found, MINIMUM);
console.log(
  `${reached ? "passed" : "failed"}   coverage: the tests run ${percentRun(found)}% of the ${found.counted} ${which} that the report counts, and ${MINIMUM}% is asked`,
);
if (!reached) for (const [file, lines] of found.missed) console.log(`  run by no test: ${file} ${asRanges(lines)}`);

const code = trackedTexts(plugin, CODE);
// A file that no test loads is not in the report, and its lines would count for nothing: the tests' own files and
// the scripts of the work on the plugin apart, every file of the code has to be there.
const unknown = [...code.keys()].filter((file) => !coverage.has(file) && !/\.test\.ts$|(^|\/)dev-[^/]+$/.test(file));
for (const file of unknown) console.log(`failed   ${file} is loaded by no test: the report does not name it`);

const duplicates = findDuplicates(code, base === undefined ? null : read);
console.log(
  `${duplicates.length === 0 ? "passed" : "failed"}   duplicates: ${duplicates.length} among the ${which} under ${CODE.join(", ")}`,
);
for (const duplicate of duplicates) console.log(`  ${duplicateLine(duplicate)}`);

process.exitCode = reached && unknown.length === 0 && duplicates.length === 0 ? 0 : 1;
