import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import type { RunResult } from "../../../src/lib/exec.ts";
import { blastFromGraph, configText, graphBlast, runDependencyCruiser, type GraphRunner } from "../../../src/commands/review/graph.ts";
import { makeTempDir } from "../../helpers/repo.ts";

function mod(source: string, ...deps: (string | [module: string, resolved: string, couldNotResolve?: boolean])[]) {
  return {
    source,
    dependencies: deps.map((dep) =>
      typeof dep === "string"
        ? { module: dep, resolved: dep, couldNotResolve: false }
        : { module: dep[0], resolved: dep[1], couldNotResolve: dep[2] ?? false },
    ),
  };
}

const ok = (stdout: string): RunResult => ({ code: 0, stdout, stderr: "", timedOut: false });

test("direct dependents are one entry each; indirect ones are one entry together", () => {
  const modules = [
    mod("src/a.ts"),
    mod("src/b.ts", "src/a.ts"),
    mod("src/c.ts", "src/b.ts"),
    mod("src/d.ts", "src/c.ts", "src/a.ts"),
    mod("src/e.ts", "src/c.ts"),
    mod("src/changed-too.ts", "src/a.ts"),
    mod("src/other.ts", "node:fs"),
  ];
  const blast = blastFromGraph(modules, ["src/a.ts", "src/changed-too.ts"], []);
  assert.deepEqual(blast.entries, [
    "[dependent] src/b.ts imports src/a.ts",
    "[dependent] src/d.ts imports src/a.ts",
    "[dependents] 2 files depend on the changed files through the ones above: src/c.ts, src/e.ts",
  ]);
  assert.deepEqual(blast.notes, []);
});

test("edges into a touched package's built output and to removed files are flagged", () => {
  const modules = [
    mod("app/main.ts", ["@acme/lib", "packages/lib/dist/index.js"], ["@acme/other", "packages/other/dist/index.js"], ["./old.js", "./old.js", true], ["missing-pkg", "missing-pkg", true]),
    mod("app/more.ts", ["../lib/gone", "../lib/gone", true]),
  ];
  const blast = blastFromGraph(modules, ["packages/lib/src/x.ts"], ["app/old.ts", "lib/gone/index.ts"]);
  assert.deepEqual(blast.entries, [
    "[dependent] app/main.ts imports @acme/lib, which resolves to built output (packages/lib/dist/index.js): its use of the changed sources is not traced",
    "[dependent] app/main.ts imports ./old.js, which this change removes or renames",
    "[dependent] app/more.ts imports ../lib/gone, which this change removes or renames",
  ]);
  assert.match(blast.notes[0] ?? "", /^1 imports of packages or aliases could not be resolved/);
});

test("the temporary configuration keeps type-only edges and edges into built output", () => {
  const config = configText(true);
  assert.match(config, /"tsPreCompilationDeps": true/);
  assert.match(config, /"fileName": "tsconfig.json"/);
  assert.match(config, /"doNotFollow": \{\s*"path": "\(\^\|\/\)\(node_modules\|dist\|build\)\/"/);
  assert.match(config, /"conditionNames": \[\s*"import",\s*"default"\s*\]/);
  assert.doesNotMatch(configText(false), /tsConfig/);
});

test("graphBlast runs the tool in the repository with a temporary config, and says when it fails", async (t) => {
  const root = makeTempDir(t);
  let seen: { cwd: string; args: string[]; config: string } | undefined;
  const runner: GraphRunner = (cwd, args) => {
    seen = { cwd, args, config: readFileSync(args[2] ?? "", "utf8") };
    return Promise.resolve(ok(JSON.stringify({ modules: [mod("src/a.ts"), mod("src/b.ts", "src/a.ts")], summary: {} })));
  };
  const blast = await graphBlast(root, ["src/a.ts"], [], runner);
  assert.equal(seen?.cwd, root);
  assert.deepEqual(seen?.args.filter((arg) => !arg.endsWith(".cjs")), [".", "--config", "--output-type", "json", "--no-progress"]);
  assert.doesNotMatch(seen?.config ?? "", /tsConfig/);
  assert.deepEqual(blast.entries, ["[dependent] src/b.ts imports src/a.ts"]);

  const failed = await graphBlast(root,["src/a.ts"], [], () => Promise.resolve({ code: 1, stdout: "", stderr: "boom\nreason\u001b[31m!\u0007", timedOut: false }));
  assert.match(failed.entries[0] ?? "", /^\[dependents\] the import graph could not be built \(dependency-cruiser exit 1: reason! \(control or invisible characters removed: 6\)\)/);
});

test("the real runner pins both packages, through pnpm dlx with the kit's settings", { skip: process.platform !== "win32" && "pnpm is an executable outside Windows" }, async (t) => {
  // npm_execpath points pnpm.ts at a stand-in pnpm.mjs that prints its arguments: nothing is downloaded.
  const dir = makeTempDir(t);
  const stand = path.join(dir, "pnpm.mjs");
  writeFileSync(stand, "process.stdout.write(JSON.stringify(process.argv.slice(2)));\n");
  const original = process.env["npm_execpath"];
  process.env["npm_execpath"] = stand;
  t.after(() => {
    if (original === undefined) delete process.env["npm_execpath"];
    else process.env["npm_execpath"] = original;
  });
  const result = await runDependencyCruiser(dir, [".", "--output-type", "json"]);
  assert.deepEqual(JSON.parse(result.stdout), [
    "--silent",
    "dlx",
    "--config.minimumReleaseAge=10080",
    "--config.minimumReleaseAgeIgnoreMissingTime=false",
    "--config.trustPolicy=no-downgrade",
    "--package=dependency-cruiser@18.9.0",
    "--package=typescript@6.0.3",
    "depcruise",
    ".",
    "--output-type",
    "json",
  ]);
});
