import assert from "node:assert/strict";
import { test } from "node:test";
import { contractEntries, parseDiff } from "../../../src/commands/review/contracts.ts";

function diffOf(file: string, removed: string[], added: string[]): string {
  return [
    `diff --git a/${file} b/${file}`,
    "index 1111111..2222222 100644",
    `--- a/${file}`,
    `+++ b/${file}`,
    "@@ -1,2 +1,2 @@",
    " unchanged",
    ...removed.map((line) => `-${line}`),
    ...added.map((line) => `+${line}`),
    "",
  ].join("\n");
}

test("parseDiff splits added and removed lines by file, header lines aside", () => {
  const text = [
    diffOf("src/a.ts", ["-- a removed line that starts with dashes"], ["+++ an added one with pluses"]),
    "diff --git a/old.ts b/new.ts",
    "similarity index 100%",
    "rename from old.ts",
    "rename to new.ts",
    "diff --git a/gone.ts b/gone.ts",
    "deleted file mode 100644",
    "--- a/gone.ts",
    "+++ /dev/null",
    "@@ -1 +0,0 @@",
    "-export const gone = 1;",
  ].join("\n");
  assert.deepEqual(parseDiff(text), [
    { path: "src/a.ts", removed: ["-- a removed line that starts with dashes"], added: ["+++ an added one with pluses"] },
    { path: "new.ts", removed: [], added: [] },
    { path: "gone.ts", removed: ["export const gone = 1;"], added: [] },
  ]);
});

test("changed export lines are a contract entry; other lines and moved exports are not", () => {
  const files = parseDiff(diffOf("src/lib.ts", ["export function load(path: string) {"], ["export function load(path: string, strict = false) {", "const local = 1;"]));
  assert.deepEqual(contractEntries(files), [
    "[contract] exports in src/lib.ts: - export function load(path: string) { | + export function load(path: string, strict = false) {",
  ]);
  assert.deepEqual(contractEntries(parseDiff(diffOf("src/lib.ts", ["const a = 1;"], ["const a = 2;"]))), []);
  assert.deepEqual(contractEntries(parseDiff(diffOf("src/lib.ts", ["  export const a = 1;"], ["export const a = 1;"]))), []);
});

test("routes, migrations, environment variables and command options are listed, environment values aside", () => {
  const files = parseDiff(
    diffOf("src/server.ts", ['const key = process.env["OLD_KEY"];'], ["app.post('/items', create);", "const key = process.env.NEW_KEY;"]) +
      diffOf("src/routes/items.ts", ["const limit = 10;"], ["const limit = 20;"]) +
      diffOf("db/migrations/002_add.sql", [], ["alter table items add column note text;"]) +
      diffOf(".env.example", ["OLD_KEY=old-value"], ["NEW_KEY=new-value"]) +
      diffOf("src/cli.ts", ['    quiet: { type: "boolean" },'], ['    verbose: { type: "boolean" },', 'program.option("-d, --dry-run");']),
  );
  assert.deepEqual(contractEntries(files), [
    "[contract] routes in src/server.ts: + app.post('/items', create);",
    '[contract] environment variables in src/server.ts: - const key = process.env["OLD_KEY"]; | + const key = process.env.NEW_KEY;',
    "[contract] routes in src/routes/items.ts",
    "[contract] database schema or migrations in db/migrations/002_add.sql",
    "[contract] environment variables in .env.example: - OLD_KEY | + NEW_KEY",
    '[contract] command options in src/cli.ts: - quiet: { type: "boolean" }, | + verbose: { type: "boolean" }, | + program.option("-d, --dry-run");',
  ]);
});

test("package.json counts its interface only; configuration files count, lockfiles and test fixtures do not", () => {
  const files = parseDiff(
    diffOf("package.json", ['  "bin": "a",', '    "typescript": "6.0.0"'], ['  "bin": "b",', '    "typescript": "6.0.3"', '    "./cli": "./dist/cli.js"']) +
      diffOf("config/app.json", ['"port": 1'], ['"port": 2']) +
      diffOf("pnpm-lock.yaml", ["a"], ["b"]) +
      diffOf("test/fixtures/x.json", ["1"], ["2"]) +
      diffOf(".github/workflows/ci.yml", ["a"], ["b"]),
  );
  assert.deepEqual(contractEntries(files), [
    '[contract] package interface in package.json: - "bin": "a", | + "bin": "b", | + "./cli": "./dist/cli.js"',
    "[contract] configuration in config/app.json",
    "[contract] configuration in .github/workflows/ci.yml",
  ]);
});
