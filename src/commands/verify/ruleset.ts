// The kit's rule set for a stack, `rulesets/<stack>/ruleset.json`, and the check of the settings it requires in
// project-owned configs (design §6 "Configs"). Nothing is copied into projects: verify applies it at run time.
//
// {
//   "lint": { "packages": ["<pkg>@<exact>", ...], "bin": "<binary>", "args": ["...", "{config}", "{files}"],
//             "config": "<file in the rule set's folder>" },
//   "required": [ { "file": "tsconfig.json", "path": "compilerOptions.strict", "equals": true },
//                 { "file": "pnpm-workspace.yaml", "path": "minimumReleaseAge", "atLeast": 10080 } ]
// }
// `path` is a dot path into the parsed file: JSON (comments allowed), or a top-level key of a YAML file.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { CliError, EXIT } from "../../lib/errors.ts";
import { hasFields, isRecord, isStringArray, readJsonFileIfExists } from "../../lib/json.ts";
import { parseExact } from "./deps.ts";
import { parseJsonc, readTopLevelYaml } from "./settings.ts";
import { failed, passed, type StepResult } from "./step.ts";

export interface LintSpec {
  packages: string[];
  bin: string;
  args: string[];
  /** The config file: its name in ruleset.json, its absolute path once loaded. */
  config: string;
}

export type Requirement = { file: string; path: string } & ({ equals: unknown } | { atLeast: number });

export interface Ruleset {
  stack: string;
  lint: LintSpec | undefined;
  required: Requirement[];
}

/** The kit's rule set for a stack, or undefined when it has none. A malformed one is the kit's own bug. */
export function loadRuleset(kitRoot: string, stack: string): Ruleset | undefined {
  const file = path.join(kitRoot, "rulesets", stack, "ruleset.json");
  const value = readJsonFileIfExists(file);
  if (value === undefined) return undefined;
  const lint = isRecord(value) ? value["lint"] : null;
  const required = isRecord(value) ? (value["required"] ?? []) : null;
  if ((lint === undefined || isLintSpec(lint)) && Array.isArray(required) && required.every(isRequirement)) {
    return { stack, lint: lint && { ...lint, config: path.join(path.dirname(file), lint.config) }, required };
  }
  throw new CliError(
    `${file} is not a valid rule set: see the format in src/commands/verify/ruleset.ts`,
    EXIT.internal,
  );
}

function isLintSpec(value: unknown): value is LintSpec {
  if (
    !hasFields(value, { bin: "string", config: "string" }) ||
    !isStringArray(value["packages"]) ||
    !isStringArray(value["args"])
  )
    return false;
  // Exact versions only: lint must give the same answer on every host and in CI.
  return (
    value["packages"].length > 0 &&
    value["packages"].every((spec) => parseExact(spec) !== undefined) &&
    /^[\w.-]+$/.test(value.config)
  );
}

function isRequirement(value: unknown): value is Requirement {
  if (!isRecord(value) || typeof value["file"] !== "string" || typeof value["path"] !== "string") return false;
  const file = value["file"];
  const inProject = !path.isAbsolute(file) && !file.split(/[\\/]/).includes("..");
  const oneCheck = "equals" in value ? !("atLeast" in value) : typeof value["atLeast"] === "number";
  return inProject && /\.(jsonc?|ya?ml)$/i.test(file) && value["path"] !== "" && oneCheck;
}

/** Checks that the project's own configs hold every setting the rule sets require. */
export function checkConfigs(root: string, rulesets: Ruleset[]): StepResult {
  const required = rulesets.flatMap((ruleset) => ruleset.required);
  const problems = required.flatMap((requirement) => problem(root, requirement) ?? []);
  if (problems.length > 0) return failed("configs", `${problems.length} required setting(s) missing`, problems);
  return passed(
    "configs",
    required.length === 0 ? "no required settings" : `${required.length} required settings present`,
  );
}

function problem(root: string, requirement: Requirement): string | undefined {
  const { file, path: dotPath } = requirement;
  const want = "equals" in requirement ? JSON.stringify(requirement.equals) : `at least ${requirement.atLeast}`;
  if (!existsSync(path.join(root, file))) return `${file} is missing: it must set ${dotPath} to ${want}`;
  let actual: unknown;
  try {
    const text = readFileSync(path.join(root, file), "utf8");
    actual = /\.ya?ml$/i.test(file) ? Object.fromEntries(readTopLevelYaml(text)) : parseJsonc(text);
  } catch {
    // Never the parser's message: it quotes the text around the error, and a config can hold a token.
    return `${file} cannot be read or parsed`;
  }
  for (const key of dotPath.split(".")) actual = isRecord(actual) ? actual[key] : undefined;
  const ok =
    "equals" in requirement
      ? isDeepStrictEqual(actual, requirement.equals)
      : typeof actual === "number" && actual >= requirement.atLeast;
  if (ok) return undefined;
  const found = actual === undefined ? "not set" : `found ${JSON.stringify(actual)}`;
  return `${file}: ${dotPath} must be ${want} (${found})`;
}
