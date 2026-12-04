// Which areas and stacks a file belongs to (design §8 "Mapping").
//
// standards/areas.json holds the defaults:
// {
//   "areas":  { "<area>":  { "sensitive": true, "paths": ["<pattern>", ...] } },
//   "stacks": { "<stack>": { "paths": ["<pattern>", ...] } }
// }
// A project adds its own area paths and sensitive paths in honsha.json. Patterns follow src/lib/glob.ts.
// An area marked sensitive calls for the security reviewer (design §9).
import { CliError } from "./errors.ts";
import { matchAny } from "./glob.ts";
import { hasFields, isRecord, isStringArray, readJsonFile } from "./json.ts";
import { kitPath } from "./paths.ts";
import { checkPatterns, type ProjectConfig } from "./project.ts";

export interface AreaDefinition {
  sensitive: boolean;
  paths: string[];
}

export interface AreaMap {
  areas: Record<string, AreaDefinition>;
  stacks: Record<string, { paths: string[] }>;
}

export interface Classification {
  /** Area name → the given files that belong to it. */
  areas: Map<string, string[]>;
  /** Stack name → the given files that belong to it. */
  stacks: Map<string, string[]>;
  /** Files in a sensitive area or on a path the project marked sensitive. */
  sensitiveFiles: string[];
}

export const AREA_MAP_FILE = kitPath("standards", "areas.json");

const NAME = /^[a-z][a-z0-9-]*$/;

export function loadAreaMap(file: string = AREA_MAP_FILE): AreaMap {
  return parseAreaMap(readJsonFile(file), file);
}

export function parseAreaMap(value: unknown, source: string): AreaMap {
  const problems: string[] = [];
  if (!isRecord(value) || !isRecord(value["areas"]) || !isRecord(value["stacks"])) {
    throw new CliError(`${source}: must be an object with "areas" and "stacks" objects`);
  }
  const areas: Record<string, AreaDefinition> = {};
  for (const [name, definition] of Object.entries(value["areas"])) {
    if (!NAME.test(name)) problems.push(`invalid area name "${name}"`);
    if (!hasFields(definition, { sensitive: "boolean" })) problems.push(`area "${name}" needs "sensitive": true or false`);
    else areas[name] = { sensitive: definition.sensitive, paths: checkPaths(definition["paths"], `area "${name}"`, problems) };
  }
  const stacks: Record<string, { paths: string[] }> = {};
  for (const [name, definition] of Object.entries(value["stacks"])) {
    if (!NAME.test(name)) problems.push(`invalid stack name "${name}"`);
    if (isRecord(definition)) stacks[name] = { paths: checkPaths(definition["paths"], `stack "${name}"`, problems) };
    else problems.push(`stack "${name}" must be an object`);
  }
  if (problems.length > 0) throw new CliError(`${source}:\n  - ${problems.join("\n  - ")}`);
  return { areas, stacks };
}

/**
 * Sorts files (POSIX paths relative to the repository root) into areas and stacks. With a project, its
 * extra area paths and sensitive paths count too, and only its declared stacks are considered.
 */
export function classify(files: readonly string[], map: AreaMap, project?: ProjectConfig): Classification {
  const areas = new Map<string, string[]>();
  const stacks = new Map<string, string[]>();
  const sensitiveFiles: string[] = [];
  const areaNames = new Set([...Object.keys(map.areas), ...Object.keys(project?.areas ?? {})]);

  for (const file of files) {
    let sensitive = project !== undefined && matchAny(file, project.sensitive);
    for (const area of areaNames) {
      const patterns = [...(map.areas[area]?.paths ?? []), ...(project?.areas[area] ?? [])];
      if (matchAny(file, patterns)) {
        areas.set(area, [...(areas.get(area) ?? []), file]);
        if (map.areas[area]?.sensitive) sensitive = true;
      }
    }
    for (const [stack, definition] of Object.entries(map.stacks)) {
      if (project && !project.stacks.includes(stack)) continue;
      if (matchAny(file, definition.paths)) stacks.set(stack, [...(stacks.get(stack) ?? []), file]);
    }
    if (sensitive) sensitiveFiles.push(file);
  }
  return { areas, stacks, sensitiveFiles };
}

function checkPaths(paths: unknown, where: string, problems: string[]): string[] {
  if (isStringArray(paths) && paths.length > 0) return checkPatterns(paths, where, problems);
  problems.push(`${where} needs a non-empty "paths" list`);
  return [];
}
