// The points of the standard on the dependencies, which `honsha doctor` says: a project that names no package has none.

import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { kindIn } from "../../base/files.ts";
import { mustGitNames } from "../../base/git.ts";
import { asObject } from "../../base/json.ts";
import type { Project } from "../../base/project.ts";
import { type Line, point, pointIn } from "../../base/report.ts";
import { shownName } from "../../base/text.ts";
import { namesPackages } from "./outdated.ts";
import { settingsOf } from "./settings.ts";

/** The files of these names that git holds. */
const named = (tracked: string[], name: RegExp): string[] => tracked.filter((file) => name.test(basename(file)));

/** The text of each: none through a symbolic link, which may lead out. */
const textsOf = (root: string, files: string[]): string[] =>
  files.filter((file) => kindIn(root, file) === "file").map((file) => readFileSync(join(root, file), "utf8"));

/** The groups of a `package.json` whose versions are the project's to choose: a peer's is its user's. */
const GROUPS = ["dependencies", "devDependencies", "optionalDependencies"];

/** One version, which lets no other in. */
const EXACT = /^[=v]?\d+\.\d+\.\d+(?:[-+][\w.+-]+)?$/;

/**
 * Whether a manifest lets another version of the package in: `^1.2.3`, `1.x`, `>=2`, `latest`, also where it names the
 * registry, as `npm:b@^1.2.3` and `jsr:^1.2.3`. An address, a folder or a word of the package manager's, as
 * `workspace:*`, is no version.
 */
function isRange(version: string): boolean {
  const own = version.trim().replace(/^(?:npm|jsr):(?:@[^/@]+\/)?(?:[^@/]+@)?/, "");
  return !/[:/]/.test(own) && !EXACT.test(own);
}

/** What a `package.json` holds. One that does not parse holds nothing here: the package manager stops on it and says so. */
function manifestIn(text: string): Record<string, unknown> {
  try {
    return asObject(JSON.parse(text));
  } catch {
    return {};
  }
}

/** What a manifest gives versions to: its groups, and the catalogs that Bun keeps there, whose versions other manifests take. */
const versionsIn = (manifest: Record<string, unknown>): unknown[] => [
  ...GROUPS.map((group) => manifest[group]),
  ...[manifest, asObject(manifest.workspaces)].flatMap(({ catalog, catalogs }) => [
    catalog,
    ...Object.values(asObject(catalogs)),
  ]),
];

/**
 * The dependencies of a manifest that are given as a range. A package of the repository itself is no exception: whether one
 * that is asked at any version comes from there or from the registry is each package manager's to decide.
 */
const rangesIn = (manifest: Record<string, unknown>): string[] =>
  versionsIn(manifest).flatMap((versions) =>
    Object.entries(asObject(versions)).flatMap(([name, version]) =>
      typeof version === "string" && isRange(version) ? [name] : [],
    ),
  );

/** The same in the catalogs of a `pnpm-workspace.yaml` or a `.yarnrc.yml`: a name and a version a line. */
function rangesOfCatalogs(text: string): string[] {
  let isCatalog = false;
  return text.split("\n").flatMap((line) => {
    if (/^[^\s#]/.test(line)) isCatalog = /^catalogs?:/.test(line);
    const [, name, version] = /^ +["']?(@?[\w./-]+)["']?: +["']?([^\s"'#][^"'#]*)/.exec(line) ?? [];
    return isCatalog && name !== undefined && version !== undefined && isRange(version) ? [name] : [];
  });
}

function exactVersions(root: string, manifests: string[], catalogs: string[]): string | null {
  const names = [
    ...textsOf(root, manifests).map(manifestIn).flatMap(rangesIn),
    ...textsOf(root, catalogs).flatMap(rangesOfCatalogs),
  ];
  if (names.length === 0) return null;
  const shown = [...new Set(names)].slice(0, 5).map(shownName).join(", ");
  return `${names.length} ${names.length === 1 ? "is" : "are"} given as a range, as ${shown}: an update of the lockfile may then take a version that nobody chose`;
}

/** The package managers that can refuse a young version, each by its lockfile, with where the setting is and its name. */
const WAITS = [
  {
    lockfile: /^pnpm-lock\.yaml$/,
    file: /^pnpm-workspace\.yaml$/,
    key: "minimumReleaseAge",
    at: "`pnpm-workspace.yaml`",
  },
  { lockfile: /^package-lock\.json$/, file: /^\.npmrc$/, key: "min-release-age", at: "`.npmrc`" },
  { lockfile: /^yarn\.lock$/, file: /^\.yarnrc\.yml$/, key: "npmMinimalAgeGate", at: "`.yarnrc.yml`" },
  { lockfile: /^bun\.lockb?$/, file: /^bunfig\.toml$/, key: "minimumReleaseAge", at: "`bunfig.toml`" },
  {
    lockfile: /^uv\.lock$/,
    file: /^(uv|pyproject)\.toml$/,
    key: "exclude-newer",
    // A new `uv.toml` would take away all that `[tool.uv]` says beside it, as the index that packages come from.
    at: "`[tool.uv]` of `pyproject.toml`, or in `uv.toml` where there is one",
  },
];

export function standardLines(project: Project): Line[] {
  const { root } = project;
  const tracked = mustGitNames(root, "ls-files");
  if (!tracked.some(namesPackages)) return [];
  const waits = WAITS.filter(({ lockfile }) => tracked.some((file) => lockfile.test(basename(file))));
  // A wait of 0, whatever unit or comment follows it, is none. How long another is no line judges, nor which folders it
  // reaches: each package manager counts in its own unit, and looks for its settings in its own way.
  const young = waits.filter(({ file, key }) => {
    const wait = new RegExp(`^[ \\t]*"?${key}"?[ \\t]*[:=][ \\t]*["']?(?!0+(?![\\d.]))[^\\s"'#;]`, "m");
    return !textsOf(root, named(tracked, file)).some((text) => wait.test(text));
  });
  // Where one of the files is a link, it may hold the wait: it is not known.
  const without = young.filter(({ file }) => !named(tracked, file).some((each) => kindIn(root, each) === "link"));
  const manifests = named(tracked, /^package\.json$/);
  const catalogs = named(tracked, /^(pnpm-workspace\.yaml|\.yarnrc\.yml)$/);
  return [
    point(
      "outdated",
      "the command that lists what can be updated",
      settingsOf(project).outdated.length > 0
        ? null
        : "`outdated` in the profile names none. It is the one of the package manager that lists it and changes nothing",
    ),
    ...(manifests.length === 0
      ? []
      : [
          pointIn(
            root,
            [...manifests, ...catalogs],
            "exactVersions",
            "the exact version of each dependency",
            exactVersions(root, manifests, catalogs),
          ),
        ]),
    ...(waits.length === 0
      ? []
      : [
          pointIn(
            root,
            young.flatMap(({ file }) => named(tracked, file)),
            "releaseAge",
            "a wait before a new version is taken",
            without.length === 0
              ? null
              : `no file of the repository has the package manager refuse a version that was published in the last days, when one that was tampered with is most often found: ${without.map(({ key, at }) => `\`${key}\` in ${at}`).join(", ")}`,
          ),
        ]),
  ];
}
