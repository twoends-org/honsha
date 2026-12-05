// A project's own settings: `honsha.json` at the repository root (design §6).
//
// {
//   "stacks": ["typescript"],                    the project's stacks; each has standards/stacks/<stack>.md
//   "verify": { "types": "pnpm run typecheck" }, named command lines that `verify` runs, in order
//   "areas": { "secrets": ["config/keys/**"] },  optional: paths the defaults in standards/areas.json miss
//   "sensitive": ["src/billing/**"]              optional: more paths that call for the security reviewer
// }
import path from "node:path";
import { CliError } from "./errors.ts";
import { globToRegExp } from "./glob.ts";
import { isRecord, isStringArray, readJsonFileIfExists } from "./json.ts";
import { quoted } from "./quoted.ts";

export const PROJECT_FILE = "honsha.json";

export interface ProjectConfig {
  stacks: string[];
  verify: Record<string, string>;
  areas: Record<string, string[]>;
  sensitive: string[];
}

const NAME = /^[a-z][a-z0-9-]*$/;
const KEYS = new Set(["stacks", "verify", "areas", "sensitive"]);

/** Returns the project's settings, or undefined when the repository has no honsha.json. */
export function loadProjectConfig(root: string): ProjectConfig | undefined {
  const file = path.join(root, PROJECT_FILE);
  const value = readJsonFileIfExists(file);
  return value === undefined ? undefined : parseProjectConfig(value, file);
}

/** Validates the settings; throws one error that lists every problem found. */
export function parseProjectConfig(value: unknown, source: string): ProjectConfig {
  if (!isRecord(value)) throw new CliError(`${source}: must be a JSON object`);
  const problems = Object.keys(value)
    .filter((key) => !KEYS.has(key))
    .map((key) => `unknown key "${key}"`);

  const stacks = isStringArray(value["stacks"]) ? value["stacks"] : [];
  if (stacks.length === 0) problems.push(`"stacks" must be a non-empty list of names`);
  for (const stack of stacks) if (!NAME.test(stack)) problems.push(`invalid stack name "${stack}"`);

  const verify: Record<string, string> = {};
  if (!isRecord(value["verify"])) problems.push(`"verify" must be an object of named command lines`);
  for (const [name, command] of Object.entries(isRecord(value["verify"]) ? value["verify"] : {})) {
    if (!NAME.test(name)) problems.push(`invalid verify step name "${name}"`);
    if (typeof command === "string" && command.trim() !== "") verify[name] = command;
    else problems.push(`verify step "${name}" needs a command line`);
  }

  const areas: Record<string, string[]> = {};
  const areaPatterns = value["areas"] ?? {};
  if (!isRecord(areaPatterns)) problems.push(`"areas" must be an object of area name to path patterns`);
  for (const [area, patterns] of Object.entries(isRecord(areaPatterns) ? areaPatterns : {})) {
    if (!NAME.test(area)) problems.push(`invalid area name "${area}"`);
    areas[area] = checkPatterns(patterns, `areas.${area}`, problems);
  }

  const sensitive = checkPatterns(value["sensitive"] ?? [], "sensitive", problems);
  if (problems.length > 0) throw new CliError(`${source}:\n  - ${problems.join("\n  - ")}`);
  return { stacks, verify, areas, sensitive };
}

/** The patterns, each checked by glob.ts; a problem with each is added to `problems`. */
export function checkPatterns(patterns: unknown, where: string, problems: string[]): string[] {
  if (!isStringArray(patterns)) {
    problems.push(`"${where}" must be a list of path patterns`);
    return [];
  }
  for (const pattern of patterns) {
    try {
      globToRegExp(pattern);
    } catch (error) {
      problems.push(`${where}: ${quoted(error)}`);
    }
  }
  return patterns;
}
