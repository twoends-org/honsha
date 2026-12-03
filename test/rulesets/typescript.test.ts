// The TypeScript stack's kit-owned files: the rule set `verify` applies, the stack standard, and the tools to watch.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { BUDGET } from "../../src/lib/budgets.ts";
import { isRecord, isStringArray, readJsonFile } from "../../src/lib/json.ts";
import { KIT_ROOT, kitPath } from "../../src/lib/paths.ts";
import { readStandard } from "../../src/lib/standards.ts";
import { parseJsonc, readTopLevelYaml } from "../../src/commands/verify/settings.ts";

const RULESET_DIR = kitPath("rulesets", "typescript");
const EXACT_PACKAGE = /^(@[a-z0-9-]+\/)?[a-z0-9][a-z0-9._-]*@\d+\.\d+\.\d+$/;
const DOT_PATH = /^[A-Za-z_][\w-]*(\.[A-Za-z_][\w-]*)*$/;

interface Requirement {
  file: string;
  path: string;
  /** Which of the two checks the entry states. */
  checks: string[];
  equals: unknown;
  atLeast: unknown;
}

function ruleset(): Record<string, unknown> {
  const value = readJsonFile(path.join(RULESET_DIR, "ruleset.json"));
  assert.ok(isRecord(value), "ruleset.json is an object");
  return value;
}

function lintPackages(): string[] {
  const lint = ruleset()["lint"];
  assert.ok(isRecord(lint));
  const packages = lint["packages"];
  assert.ok(isStringArray(packages) && packages.length > 0);
  return packages;
}

function requirements(): Requirement[] {
  const required = ruleset()["required"];
  assert.ok(Array.isArray(required) && required.length > 0, "required is a non-empty list");
  return required.map((entry: unknown): Requirement => {
    assert.ok(isRecord(entry), "each requirement is an object");
    const { file, path: dotPath } = entry;
    assert.ok(typeof file === "string" && typeof dotPath === "string");
    const checks = ["equals", "atLeast"].filter((check) => check in entry);
    return { file, path: dotPath, checks, equals: entry["equals"], atLeast: entry["atLeast"] };
  });
}

function valueAt(file: string, dotPath: string): unknown {
  const text = readFileSync(path.join(KIT_ROOT, file), "utf8");
  // The reader `verify` itself uses, so the kit is held to its rule set the way every project is.
  if (/\.ya?ml$/.test(file)) return readTopLevelYaml(text).get(dotPath);
  let value: unknown = JSON.parse(text);
  for (const key of dotPath.split(".")) value = isRecord(value) ? value[key] : undefined;
  return value;
}

test("ruleset.json: the lint runs exact packages with the config and the files", () => {
  const lint = ruleset()["lint"];
  assert.ok(isRecord(lint));
  for (const pkg of lintPackages()) assert.match(pkg, EXACT_PACKAGE);
  assert.equal(typeof lint["bin"], "string");
  const args = lint["args"];
  assert.ok(isStringArray(args) && args.includes("{config}") && args.includes("{files}"));
  const config = lint["config"];
  assert.ok(typeof config === "string" && !config.includes("/") && !config.includes("\\"));
  assert.ok(existsSync(path.join(RULESET_DIR, config)), "the config file is in the rule set's folder");
});

test("ruleset.json: each requirement names a file, a path and one check", () => {
  for (const entry of requirements()) {
    assert.match(entry.file, /^[\w.-]+\.(json|ya?ml)$/);
    assert.match(entry.path, DOT_PATH);
    assert.equal(entry.checks.length, 1, `${entry.file} ${entry.path}: exactly one of equals, atLeast`);
    if (entry.checks[0] === "atLeast") assert.equal(typeof entry.atLeast, "number");
    if (/\.ya?ml$/.test(entry.file)) assert.doesNotMatch(entry.path, /\./, "a YAML path is a top-level key");
  }
  const all = requirements();
  assert.ok(all.some((entry) => entry.path === "compilerOptions.strict" && entry.equals === true));
  assert.ok(all.some((entry) => entry.path === "minimumReleaseAge" && typeof entry.atLeast === "number" && entry.atLeast >= 10_080));
});

test("ruleset.json: the kit meets its own requirements", () => {
  for (const entry of requirements()) {
    const actual = valueAt(entry.file, entry.path);
    const where = `${entry.file} ${entry.path}`;
    if (entry.checks[0] === "equals") assert.deepEqual(actual, entry.equals, where);
    else assert.ok(typeof actual === "number" && typeof entry.atLeast === "number" && actual >= entry.atLeast, where);
  }
});

test("the lint config: type-aware, and every finding an error", () => {
  const config = parseJsonc(readFileSync(path.join(RULESET_DIR, "oxlintrc.jsonc"), "utf8"));
  assert.ok(isRecord(config));
  const options = config["options"];
  assert.ok(isRecord(options) && options["typeAware"] === true, "type-aware rules report nothing without typeAware");
  const categories = config["categories"];
  assert.ok(isRecord(categories));
  for (const severity of Object.values(categories)) assert.equal(severity, "error");
  const rules = config["rules"];
  assert.ok(isRecord(rules));
  for (const [rule, setting] of Object.entries(rules)) {
    const severity: unknown = Array.isArray(setting) ? setting[0] : setting;
    assert.ok(severity === "error" || severity === "off", `${rule}: a warning exits 0`);
  }
  // Patterns would be read from the kit's folder, not the project's; extends and plugins in JavaScript run code.
  for (const key of ["ignorePatterns", "extends", "jsPlugins"]) assert.equal(key in config, false, `no ${key}`);
});

test("the stack standard fits its budget and lists its sources", () => {
  const standard = readStandard("stack", "typescript");
  assert.ok(standard.body.length <= BUDGET.stackChars, `${standard.body.length} > ${BUDGET.stackChars}`);
  assert.ok(standard.sources.length > 0);
  for (const source of standard.sources) assert.match(source, /^https:\/\/\S+$/);
});

test("the tools to watch include every package the rule set pins", () => {
  const tools = readJsonFile(kitPath("standards", "stacks", "typescript.json"));
  assert.ok(isRecord(tools));
  for (const [registry, names] of Object.entries(tools)) {
    assert.ok(["npm", "github"].includes(registry), `unknown registry ${registry}`);
    assert.ok(isStringArray(names) && names.length > 0);
  }
  const npm = tools["npm"];
  assert.ok(isStringArray(npm));
  for (const pkg of lintPackages()) {
    const name = pkg.slice(0, pkg.lastIndexOf("@"));
    assert.ok(npm.includes(name), `${name} is not watched`);
  }
});
