import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { classify, loadAreaMap, parseAreaMap } from "../../src/lib/areas.ts";
import { loadProjectConfig, parseProjectConfig } from "../../src/lib/project.ts";
import { KIT_ROOT } from "../../src/lib/paths.ts";
import { BUDGET } from "../../src/lib/budgets.ts";
import { parseStandard, standardPath } from "../../src/lib/standards.ts";

const map = parseAreaMap(
  {
    areas: {
      secrets: { sensitive: true, paths: [".env*"] },
      dependencies: { sensitive: false, paths: ["package.json"] },
    },
    stacks: { typescript: { paths: ["*.ts"] }, python: { paths: ["*.py"] } },
    hosts: { win32: "windows" },
  },
  "test",
);

test("the kit's own areas.json and honsha.json are valid", () => {
  const areas = loadAreaMap();
  assert.ok(Object.keys(areas.areas).length > 0);
  const project = loadProjectConfig(KIT_ROOT);
  assert.ok(project);
  assert.deepEqual(project.stacks, ["typescript"]);
  // The kit's code, its guards among them, calls for the security reviewer; its tests and docs do not.
  const code = ["src/cli.ts", "src/commands/monitor.ts", "src/commands/rules/locate.ts", "src/lib/glob.ts", "src/lib/invisible.ts"];
  assert.deepEqual(classify([...code, "test/lib/glob.test.ts", "docs/design.md"], areas, project).sensitiveFiles, code);
});

test("classify sorts files into areas and stacks and marks sensitive files", () => {
  const result = classify([".env.local", "apps/web/package.json", "src/a.ts", "tool.py"], map);
  assert.deepEqual(result.areas.get("secrets"), [".env.local"]);
  assert.deepEqual(result.areas.get("dependencies"), ["apps/web/package.json"]);
  assert.deepEqual(result.stacks.get("typescript"), ["src/a.ts"]);
  assert.deepEqual(result.stacks.get("python"), ["tool.py"]);
  assert.deepEqual(result.sensitiveFiles, [".env.local"]);
});

test("a project adds area paths and sensitive paths, and limits the stacks", () => {
  const project = parseProjectConfig(
    { stacks: ["typescript"], verify: { test: "pnpm test" }, areas: { secrets: ["config/keys/**"] }, sensitive: ["src/billing/**"] },
    "test",
  );
  const result = classify(["config/keys/a.json", "src/billing/pay.ts", "tool.py"], map, project);
  assert.deepEqual(result.areas.get("secrets"), ["config/keys/a.json"]);
  assert.deepEqual(result.sensitiveFiles, ["config/keys/a.json", "src/billing/pay.ts"]);
  assert.equal(result.stacks.has("python"), false);
});

test("project settings: every problem is reported at once", () => {
  assert.throws(
    () => parseProjectConfig({ stacks: [], verify: { "Bad Name": "" }, sensitive: ["*.{x"], extra: 1 }, "honsha.json"),
    (error: Error) => {
      for (const part of ["unknown key \"extra\"", "\"stacks\"", "Bad Name", "needs a command line", "unclosed"]) {
        assert.ok(error.message.includes(part), `missing: ${part}\n${error.message}`);
      }
      return true;
    },
  );
});

test("area map: sensitive must be stated, and each host names a platform and a file", () => {
  assert.throws(() => parseAreaMap({ areas: { secrets: { paths: ["*.pem"] } }, stacks: {}, hosts: {} }, "areas.json"), /sensitive/);
  assert.throws(() => parseAreaMap({ areas: {}, stacks: {} }, "areas.json"), /"hosts" objects/);
  const ownProto: unknown = JSON.parse('{ "__proto__": "windows" }');
  for (const hosts of [{ win32: "../core" }, { win32: 1 }, ownProto]) {
    assert.throws(() => parseAreaMap({ areas: {}, stacks: {}, hosts }, "areas.json"), /invalid host/);
  }
});

test("standards: the body ends where ## Sources begins", () => {
  const text = "# Secrets\r\n\r\n- Never log a token.\r\n\r\n## Sources\r\n\r\n- https://example.org/a note\r\n- https://example.org/b\r\n";
  assert.deepEqual(parseStandard(text), {
    body: "# Secrets\n\n- Never log a token.",
    sources: ["https://example.org/a", "https://example.org/b"],
  });
  assert.deepEqual(parseStandard("# Core\n\nText.\n").sources, []);
  assert.throws(() => parseStandard("# A\n\n## Sources\n\n- x\n\n## Later\n"), /last section/);
});

test("standards: names are checked", () => {
  assert.ok(standardPath("area", "ci-deploy").endsWith("ci-deploy.md"));
  assert.throws(() => standardPath("area", "../core"), /invalid/);
  assert.throws(() => standardPath("stack"), /invalid/);
  assert.throws(() => standardPath("host", "../core"), /invalid/);
});

test("standards: a host file is named as the kit's map names it, within its own budget", () => {
  assert.equal(standardPath("host", "windows"), path.join(KIT_ROOT, "standards", "hosts", "windows.md"));
  assert.equal(BUDGET.hostChars, 4000);
});
