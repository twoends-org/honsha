// The files that depend on the changed ones, from the TypeScript stack's import-graph tool (design §9).
//
// dependency-cruiser 18.9.0 with typescript 6.0.3, through a pinned `pnpm dlx` (standards/stacks/typescript.md,
// lib/pnpm.ts): it supports TypeScript ">=2 <7 || >=7.1", and with 7.0 it silently drops tsconfig aliases. The whole
// graph is read instead of being filtered with `reaches`, because the edges that hide dependents (into built output,
// to removed files) belong to modules that `reaches` leaves out.
import { existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import { programMessage, type RunResult } from "../../lib/exec.ts";
import { hasFields, isRecord, parseJson } from "../../lib/json.ts";
import { withTempDir } from "../../lib/paths.ts";
import { quoted } from "../../lib/quoted.ts";
import { pnpmDlx } from "../../lib/pnpm.ts";

/** Runs dependency-cruiser in `cwd` with these arguments. Injected in tests. */
export type GraphRunner = (cwd: string, args: string[]) => Promise<RunResult>;

export interface GraphBlast {
  /** Blast-radius entries: each needs the reviewer's answer. */
  entries: string[];
  /** Facts the reviewer should know, without an answer of their own. */
  notes: string[];
}

/** A module of dependency-cruiser's JSON output (its cruise-result schema), with the fields read here. */
interface Module {
  source: string;
  dependencies: { module: string; resolved: string; couldNotResolve: boolean }[];
}

const TOOL = ["--package=dependency-cruiser@18.9.0", "--package=typescript@6.0.3"];
/** A path into built output; the group is the folder of the package it belongs to. */
const BUILT = /^((?:.*?\/)?)(?:dist|build)\//;
const LISTED = 40;

export const runDependencyCruiser: GraphRunner = (cwd, args) =>
  pnpmDlx([...TOOL, "depcruise", ...args], { cwd, timeoutMs: 10 * 60_000 });

export function configText(hasTsConfig: boolean): string {
  const options = {
    ...(hasTsConfig ? { tsConfig: { fileName: "tsconfig.json" } } : {}),
    // Without it, `import type` edges vanish.
    tsPreCompilationDeps: true,
    // Built output is not followed but stays an edge, so imports into it can be flagged: `exclude` would drop
    // those edges silently.
    doNotFollow: { path: "(^|/)(node_modules|dist|build)/" },
    exclude: { path: "(^|/)coverage/" },
    enhancedResolveOptions: { exportsFields: ["exports"], conditionNames: ["import", "default"] },
  };
  return `module.exports = { options: ${JSON.stringify(options, null, 2)} };\n`;
}

/**
 * The blast radius from the import graph. `changed` are the paths the change leaves in place, `removed` the
 * paths it deletes or renames away; all POSIX, relative to `root`.
 */
export async function graphBlast(
  root: string,
  changed: string[],
  removed: string[],
  runner: GraphRunner,
): Promise<GraphBlast> {
  const result = await withTempDir("honsha-graph-", async (dir) => {
    const config = path.join(dir, "dependency-cruiser.cjs");
    writeFileSync(config, configText(existsSync(path.join(root, "tsconfig.json"))), "utf8");
    return runner(root, [".", "--config", config, "--output-type", "json", "--no-progress"]);
  });
  const modules = parseGraph(result);
  if (typeof modules !== "string") return blastFromGraph(modules, changed, removed);
  return {
    entries: [
      `[dependents] the import graph could not be built (${modules}): ` +
        `find the importers of the changed files with Grep`,
    ],
    notes: [],
  };
}

/** The modules of dependency-cruiser's output, or why there are none. */
function parseGraph(result: RunResult): Module[] | string {
  if (result.timedOut) return "dependency-cruiser timed out";
  if (result.code !== 0)
    return `dependency-cruiser exit ${result.code}: ${quoted(programMessage(result).split("\n").at(-1) ?? "")}`;
  const value = parseJson(result.stdout);
  const modules = isRecord(value) ? value["modules"] : undefined;
  return Array.isArray(modules) && modules.every(isModule) ? modules : "dependency-cruiser printed no module list";
}

function isModule(value: unknown): value is Module {
  const dependencies = hasFields(value, { source: "string" }) ? value["dependencies"] : undefined;
  const fields = { module: "string", resolved: "string", couldNotResolve: "boolean" } as const;
  return Array.isArray(dependencies) && dependencies.every((dependency: unknown) => hasFields(dependency, fields));
}

export function blastFromGraph(modules: Module[], changed: readonly string[], removed: readonly string[]): GraphBlast {
  const { importers, hidden, unresolved } = readEdges(modules, changed, removed);
  const isChanged = new Set(changed);
  const direct = new Map<string, Set<string>>();
  for (const file of changed) {
    for (const importer of importers.get(file) ?? []) {
      if (!isChanged.has(importer)) direct.set(importer, (direct.get(importer) ?? new Set<string>()).add(file));
    }
  }
  // Breadth first from the direct dependents: what follows them in the queue reaches the change only through them.
  const queue = [...direct.keys()];
  const seen = new Set([...changed, ...queue]);
  for (const file of queue) {
    for (const importer of importers.get(file) ?? []) {
      if (!seen.has(importer)) queue.push(importer);
      seen.add(importer);
    }
  }

  const directFiles = [...direct.keys()].toSorted();
  const indirect = queue.slice(direct.size).toSorted();
  const entries = directFiles
    .slice(0, LISTED)
    .map((file) => `[dependent] ${file} imports ${[...(direct.get(file) ?? [])].join(", ")}`);
  if (directFiles.length > LISTED) {
    entries.push(
      `[dependents] ${directFiles.length - LISTED} more files import ` +
        `the changed files: ${list(directFiles.slice(LISTED))}`,
    );
  }
  if (indirect.length > 0)
    entries.push(
      `[dependents] ${indirect.length} files depend on the changed files through the ones above: ${list(indirect)}`,
    );
  entries.push(...hidden);
  const notes =
    unresolved === 0
      ? []
      : [
          `${unresolved} imports of packages or aliases could not be resolved (are dependencies installed?): ` +
            `dependents through them are not traced.`,
        ];
  return { entries, notes };
}

/**
 * The importers of each resolved file; the edges that hide dependents (into the built output of a package the
 * change touches, or to a removed file); and how many imports of packages or aliases did not resolve.
 */
function readEdges(modules: Module[], changed: readonly string[], removed: readonly string[]) {
  const importers = new Map<string, string[]>();
  const hidden = new Set<string>();
  const removedStems = new Set(removed.map(stem).flatMap((file) => [file, file.replace(/\/index$/, "")]));
  let unresolved = 0;
  for (const { source, dependencies } of modules) {
    for (const { module, resolved, couldNotResolve } of dependencies) {
      if (!couldNotResolve) {
        importers.set(resolved, [...(importers.get(resolved) ?? []), source]);
        const owner = BUILT.exec(resolved)?.[1];
        if (owner !== undefined && changed.some((file) => file.startsWith(owner))) {
          hidden.add(
            `[dependent] ${source} imports ${module}, which resolves to built output (${resolved}): ` +
              `its use of the changed sources is not traced`,
          );
        }
      } else if (!module.startsWith(".")) {
        unresolved += 1;
      } else if (removedStems.has(stem(path.posix.join(path.posix.dirname(source), module)))) {
        hidden.add(`[dependent] ${source} imports ${module}, which this change removes or renames`);
      }
    }
  }
  return { importers, hidden, unresolved };
}

function stem(file: string): string {
  return file.replace(/\.[cm]?[jt]sx?$/, "");
}

function list(files: string[]): string {
  return files.length > LISTED
    ? `${files.slice(0, LISTED).join(", ")} and ${files.length - LISTED} more`
    : files.join(", ");
}
