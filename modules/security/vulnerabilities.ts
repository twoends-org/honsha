// The dependencies with a known vulnerability that a report of OSV-Scanner names, one for each hole of each package,
// and which of them a change brings in: those that the project did not hold before, in that package at any version.
// A hole that the change brings in is the person's alone to take, and the profile keeps what they took.

import { asList, asObject, asText, type Json, parseObject } from "../../base/json.ts";
import type { AcceptedVulnerability } from "./settings.ts";
import { graver, gravityOf, type Gravity } from "./scan.ts";

export interface Hole {
  /** The package, as its ecosystem names it. */
  package: string;
  ecosystem: string;
  version: string;
  /** The names that the databases give to the hole: that of a malicious package first, then the report's own. */
  names: string[];
  gravity: Gravity;
  /** The versions of the package that the database says correct the hole, and none where it names none. */
  corrected: string[];
}

const texts = (value: unknown): string[] => asList(value).map(asText).filter(Boolean);

/** An ecosystem without what some add after its name: `Debian:12` is Debian. */
const family = (ecosystem: string): string => ecosystem.split(":")[0] ?? "";

/** The versions that an entry of the database says correct it in this package. A range of commits names no version. */
function correctedIn(vulnerability: Json, name: string, ecosystem: string): string[] {
  return asList(vulnerability.affected)
    .map(asObject)
    .filter((affected) => {
      const named = asObject(affected.package);
      return asText(named.name) === name && family(asText(named.ecosystem)) === family(ecosystem);
    })
    .flatMap((affected) => asList(affected.ranges).map(asObject))
    .filter((range) => asText(range.type) !== "GIT")
    .flatMap((range) => asList(range.events).map((event) => asText(asObject(event).fixed)))
    .filter(Boolean);
}

/** Whether a name is one that the database gives to a malicious package. */
const isMalicious = (id: string): boolean => id.startsWith("MAL-");

/**
 * Reads the report that `osv-scanner --format json` printed, which `file` names. A hole is one of a package's
 * `groups`, which hold under one entry the names that the databases give to the same hole; a report without groups
 * gives one for each entry. What is said by one name, of a package at one version, is one hole, as where two files name it. A report that is no JSON object
 * is said by its file and where it breaks, and none of its text.
 */
export function readHoles(report: string, file: string): Hole[] {
  const holes = new Map<string, Hole>();
  for (const result of asList(parseObject(report, file, "as OSV-Scanner prints its report").results).map(asObject)) {
    for (const each of asList(result.packages).map(asObject)) {
      const named = asObject(each.package);
      const [name, ecosystem, version] = [asText(named.name), asText(named.ecosystem), asText(named.version)];
      const vulnerabilities = asList(each.vulnerabilities).map(asObject);
      const groups = Array.isArray(each.groups)
        ? each.groups.map(asObject)
        : vulnerabilities.map((vulnerability): Json => ({ ids: [vulnerability.id], aliases: vulnerability.aliases }));
      for (const group of groups) {
        const ids = texts(group.ids);
        const given = [...new Set([...ids, ...texts(group.aliases)])];
        // A package that is malicious is known by this name alone, whatever the severity, and only the first one is said.
        const names = [...given.filter(isMalicious), ...given.filter((id) => !isMalicious(id))];
        const [first] = names;
        if (first === undefined) continue;
        const corrected = vulnerabilities
          .filter((vulnerability) => ids.includes(asText(vulnerability.id)))
          .flatMap((vulnerability) => correctedIn(vulnerability, name, ecosystem));
        const key = [ecosystem, name, version, first].join("\n");
        const same = holes.get(key);
        holes.set(key, {
          package: name,
          ecosystem,
          version,
          names: [...new Set([...(same?.names ?? []), ...names])],
          gravity: graver(same?.gravity ?? "unrated", gravityOf(group.max_severity)),
          corrected: [...new Set([...(same?.corrected ?? []), ...corrected])],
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
