import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { lintArgs, runLint } from "../../../src/commands/verify/lint.ts";
import { loadRuleset, type Ruleset } from "../../../src/commands/verify/ruleset.ts";
import { KIT_ROOT } from "../../../src/lib/paths.ts";
import { pnpmDlx } from "../../../src/lib/pnpm.ts";
import { makeRepo } from "../../helpers/repo.ts";
import { fakeIo, result, testContext } from "./fixtures.ts";

test("the pinned lint's arguments fill in the config, also inside an argument, and the files", () => {
  const spec = { packages: ["linter@1.2.3"], bin: "linter", args: ["--config={config}", "{files}"], config: "/kit/lint.json" };
  assert.deepEqual(lintArgs(spec, ["/p/a.ts", "/p/b c.ts"]), ["--package=linter@1.2.3", "linter", "--config=/kit/lint.json", "/p/a.ts", "/p/b c.ts"]);
});

test("the pinned packages lint the stack's changed files, by absolute path from an empty folder", async (t) => {
  const repo = makeRepo(t);
  const io = fakeIo();
  const ctx = testContext(t, repo.dir, "HEAD", { io });
  const outcome = await runLint(ctx, rulesets(ctx.kitRoot), ["README.md", "src/a.ts", "tsconfig.json"]);
  assert.equal(outcome.status, "ok");
  assert.equal(outcome.summary, "typescript: 2 file(s) clean");
  const call = io.calls.find((c) => c.kind === "dlx");
  const cwd = call?.options?.cwd ?? "";
  assert.notEqual(cwd, repo.dir);
  assert.equal(existsSync(cwd), false, "the empty folder is removed");
  assert.deepEqual(call?.args, [
    "--package=linter@1.2.3",
    "--package=linter-types@0.4.0",
    "linter",
    "--config",
    path.join(ctx.kitRoot, "rulesets", "typescript", "lint.json"),
    path.join(repo.dir, "src", "a.ts"),
    path.join(repo.dir, "tsconfig.json"),
  ]);
});

test("changed files past cmd.exe's 8,191 chars are linted in batches that it takes, each file once, and give one result", async (t) => {
  const repo = makeRepo(t);
  const changed = Array.from({ length: 200 }, (_, at) => `src/${"long-name-".repeat(5)}${at}.ts`);
  const absolute = changed.map((file) => path.join(repo.dir, file));
  assert.ok(absolute.join(" ").length > 8_191, "the files alone pass the limit");

  const quiet = fakeIo();
  const clean = testContext(t, repo.dir, "HEAD", { io: quiet });
  const passing = await runLint(clean, rulesets(clean.kitRoot), changed);
  const batches = quiet.calls.filter((c) => c.kind === "dlx").map((c) => c.args.filter((arg) => arg.endsWith(".ts")));
  assert.ok(batches.length > 1);
  assert.deepEqual(batches.flat(), absolute);
  for (const files of batches) assert.ok(files.join(" ").length <= 6_000);
  assert.deepEqual([passing.status, passing.summary], ["ok", "typescript: 200 file(s) clean"]);

  // A batch that fails fails the step, with its own output; the others add nothing.
  let calls = 0;
  const io = fakeIo({ dlx: () => Promise.resolve(++calls === 2 ? result(1, "b.ts:1:1 no-explicit-any\n") : result(0)) });
  const ctx = testContext(t, repo.dir, "HEAD", { io });
  const failing = await runLint(ctx, rulesets(ctx.kitRoot), changed);
  assert.ok(calls > 2);
  assert.equal(failing.status, "failed");
  assert.deepEqual(failing.details, ["typescript: linter exited 1", "b.ts:1:1 no-explicit-any"]);
});

test("no changed file of the stack means no lint run", async (t) => {
  const repo = makeRepo(t);
  const io = fakeIo();
  const ctx = testContext(t, repo.dir, "HEAD", { io });
  const outcome = await runLint(ctx, rulesets(ctx.kitRoot), ["README.md"]);
  assert.equal(outcome.summary, "typescript: no changed files");
  assert.equal(io.calls.length, 0);
});

test("lint findings fail the step with the tool's output", async (t) => {
  const repo = makeRepo(t);
  const io = fakeIo({ dlx: () => Promise.resolve(result(1, "src/a.ts:1:1 no-explicit-any\n")) });
  const ctx = testContext(t, repo.dir, "HEAD", { io });
  const outcome = await runLint(ctx, rulesets(ctx.kitRoot), ["src/a.ts"]);
  assert.equal(outcome.status, "failed");
  assert.deepEqual(outcome.details, ["typescript: linter exited 1", "src/a.ts:1:1 no-explicit-any"]);
});

// Runs the kit's real rule set through pnpm dlx (network on first use): HONSHA_LIVE_LINT=1 to run it. A floating
// promise is reported only when the type-aware rules really ran, so a pass here cannot be vacuous.
test("live: the kit's TypeScript lint fails a floating promise", { skip: process.env["HONSHA_LIVE_LINT"] !== "1" }, async (t) => {
  const repo = makeRepo(t, {
    "tsconfig.json": '{ "compilerOptions": { "strict": true, "module": "nodenext", "target": "esnext" } }\n',
    "src/a.ts": "export async function later(): Promise<number> {\n  return await Promise.resolve(1);\n}\nlater();\n",
  });
  const ctx = testContext(t, repo.dir, "HEAD", { io: { ...fakeIo(), dlx: pnpmDlx }, kitRoot: KIT_ROOT });
  const outcome = await runLint(ctx, rulesets(KIT_ROOT), ["src/a.ts"]);
  assert.equal(outcome.status, "failed", outcome.details.join("\n"));
  assert.match(outcome.details.join("\n"), /no-floating-promises/);
});

function rulesets(kitRoot: string): Ruleset[] {
  const ruleset = loadRuleset(kitRoot, "typescript");
  assert.ok(ruleset);
  return [ruleset];
}
