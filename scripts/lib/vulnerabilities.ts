// The dependencies with a known vulnerability that a report of OSV-Scanner names, one for each hole of each package,
// and which of them a change brings in: those that the project did not hold before, in that package at any version.
// A hole that the change brings in is the person's alone to take, and the profile keeps what they took.

import { parseObject } from "./json.ts";
import type { AcceptedVulnerability } from "./profile.ts";
import { gravityOf, type Gravity } from "./scan.ts";

export interface Hole {
  /** The package, as its ecosystem names it. */
  package: string;
  ecosystem: string;
  version: string;
  /** The names that the databases give to the hole, the report's own first. */
  names: string[];
  gravity: Gravity;
  /** The versions of the package that the database says correct the hole, and none where it names none. */
  corrected: string[];
}

type Json = Record<string, unknown>;

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const object = (value: unknown): Json => (typeof value === "object" && value !== null ? (value as Json) : {});
const texts = (value: unknown): string[] => list(value).map(text).filter(Boolean);

/** An ecosystem without what some add after its name: `Debian:12` is Debian. */
const family = (ecosystem: string): string => ecosystem.split(":")[0] ?? "";

/** The versions that an entry of the database says correct it in this package. A range of commits names no version. */
function correctedIn(vulnerability: Json, name: string, ecosystem: string): string[] {
  return list(vulnerability.affected)
    .map(object)
    .filter((affected) => {
      const named = object(affected.package);
      return text(named.name) === name && family(text(named.ecosystem)) === family(ecosystem);
    })
    .flatMap((affected) => list(affected.ranges).map(object))
    .filter((range) => text(range.type) !== "GIT")
    .flatMap((range) => list(range.events).map((event) => text(object(event).fixed)))
    .filter(Boolean);
}

/**
 * Reads the report that `osv-scanner --format json` printed, which `file` names. A hole is one of a package's
 * `groups`, which hold under one entry the names that the databases give to the same hole; a report without groups
 * gives one for each name. A package that two files name at one version is read once. A report that is no JSON object
 * is said by its file and where it breaks, and none of its text.
 */
export function readHoles(report: string, file: string): Hole[] {
  const holes = new Map<string, Hole>();
  for (const result of list(parseObject(report, file, "as OSV-Scanner prints its report").results).map(object)) {
    for (const each of list(result.packages).map(object)) {
      const named = object(each.package);
      const [name, ecosystem, version] = [text(named.name), text(named.ecosystem), text(named.version)];
      const vulnerabilities = list(each.vulnerabilities).map(object);
      const groups = Array.isArray(each.groups)
        ? each.groups.map(object)
        : vulnerabilities.map((vulnerability): Json => ({ ids: [vulnerability.id], aliases: vulnerability.aliases }));
      for (const group of groups) {
        const ids = texts(group.ids);
        const names = [...new Set([...ids, ...texts(group.aliases)])];
        const [first] = names;
        if (first === undefined) continue;
        const corrected = vulnerabilities
          .filter((vulnerability) => ids.includes(text(vulnerability.id)))
          .flatMap((vulnerability) => correctedIn(vulnerability, name, ecosystem));
        holes.set([ecosystem, name, version, first].join("\n"), {
          package: name,
          ecosystem,
          version,
          names,
          gravity: gravityOf(group.max_severity),
          corrected: [...new Set(corrected)],
        });
      }
    }
  }
  return [...holes.values()];
}

/** The holes that the project did not hold before: another version of a package with the same hole brings nothing in. */
export function broughtIn(before: Hole[], after: Hole[]): Hole[] {
  return after.filter(
    (hole) =>
      !before.some(
        (held) =>
          held.ecosystem === hole.ecosystem &&
          held.package === hole.package &&
          held.names.some((name) => hole.names.includes(name)),
      ),
  );
}

/** The entry of the profile by which the person took this hole, under any of its names, or none. */
export function takenBy(hole: Hole, accepted: AcceptedVulnerability[]): AcceptedVulnerability | undefined {
  return accepted.find(
    (entry) =>
      entry.package === hole.package && hole.names.some((name) => name.toLowerCase() === entry.id.toLowerCase()),
  );
}

/**
 * How each vulnerability that the person took stands against a scan of all the project's dependencies, one line for
 * each: still there, with the versions that correct it now, or gone. `holes` is null where no scan read them.
 */
export function acceptedSaid(accepted: AcceptedVulnerability[], holes: Hole[] | null): string[] {
  return accepted.flatMap((entry) => {
    const person = `The person: ${entry.accepted}`;
    const named = `${entry.id} in ${entry.package}`;
    if (holes === null) return [`${named}: no scan read the dependencies, so nothing is known of it. ${person}`];
    const found = holes.filter((hole) => takenBy(hole, [entry]) !== undefined);
    if (found.length === 0)
      return [`${named}: the scan does not find it any more, and its entry can leave the profile. ${person}`];
    return found.map((hole) => `${holeSaid(hole)}. ${person}`);
  });
}

/** A hole in one line: `lodash 4.17.20, GHSA-35jh-r3h4-6jhm (high): corrected in 4.17.21`. */
export function holeSaid({ package: name, version, names, gravity, corrected }: Hole): string {
  const way = corrected.length > 0 ? `corrected in ${corrected.join(", ")}` : "no version corrects it";
  return `${name} ${version}, ${names[0]} (${gravity}): ${way}`;
}
