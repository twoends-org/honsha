// The dependencies with a known vulnerability that a report of OSV-Scanner names, one for each hole of each package;
// which of them a change brings in: those that the project did not hold before, in that package at any version; and the
// same beside what the repository's host warns of, for the review of the upkeep. A hole that the change brings in is the person's alone to take, and the profile keeps what they took.

import { asList, asObject, asText, type Json, parseObject } from "../../base/json.ts";
import type { Warning } from "../../base/module.ts";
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
  /** Who found it, and where, for whoever reads the line of several that look. */
  seen?: string;
  /** The versions of the package that the database says correct the hole, and none where it names none. */
  corrected: string[];
}

const texts = (value: unknown): string[] => asList(value).map(asText).filter(Boolean);

/** An ecosystem without what some add after its name: `Debian:12` is Debian. */
const family = (ecosystem: string): string => ecosystem.split(":")[0] ?? "";

/**
 * Whether two names, which one advisory gives, are of one package: a lockfile, the database, the host and the person may
 * each write it with other capitals, and one of PyPI with another sign between its words too.
 */
function isOnePackage(one: string, other: string, ecosystem: string): boolean {
  const plain = (name: string): string =>
    family(ecosystem) === "PyPI" ? name.toLowerCase().replace(/[-_.]+/g, "-") : name.toLowerCase();
  return plain(one) === plain(other);
}

/** The versions that an entry of the database says correct it in this package. A range of commits names no version. */
function correctedIn(vulnerability: Json, name: string, ecosystem: string): string[] {
  return asList(vulnerability.affected)
    .map(asObject)
    .filter((affected) => {
      const named = asObject(affected.package);
      return isOnePackage(asText(named.name), name, ecosystem) && family(asText(named.ecosystem)) === family(ecosystem);
    })
    .flatMap((affected) => asList(affected.ranges).map(asObject))
    .filter((range) => asText(range.type) !== "GIT")
    .flatMap((range) => asList(range.events).map((event) => asText(asObject(event).fixed)))
    .filter(Boolean);
}

/** Whether a name is one that the database gives to a malicious package. */
const isMalicious = (id: string): boolean => id.startsWith("MAL-");

/** Names, each once. A package that is malicious is known by that name alone, whatever the severity: the first is said. */
function inOrder(names: string[]): string[] {
  const given = [...new Set(names)];
  return [...given.filter(isMalicious), ...given.filter((id) => !isMalicious(id))];
}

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
        const names = inOrder([...ids, ...texts(group.aliases)]);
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
      isOnePackage(entry.package, hole.package, hole.ecosystem) &&
      hole.names.some((name) => name.toLowerCase() === entry.id.toLowerCase()),
  );
}

/**
 * How each vulnerability that the person took stands against a scan of all the project's dependencies, one line for
 * each: still there, with the versions that correct it now, or gone. `holes` is null where no scan read them.
 */
export const acceptedSaid = (accepted: AcceptedVulnerability[], holes: Hole[] | null): string[] =>
  acceptedStand(accepted, holes).map(({ text }) => text);

/** One that the person took, as it stands: with the hole that is still there, or null. */
interface Accepted {
  text: string;
  entry: AcceptedVulnerability;
  hole: Hole | null;
}

export function acceptedStand(accepted: AcceptedVulnerability[], holes: Hole[] | null): Accepted[] {
  return accepted.flatMap((entry) => {
    const person = `The person: ${entry.accepted}`;
    const named = `${entry.id} in ${entry.package}`;
    const without = (text: string): Accepted[] => [{ text: `${named}: ${text}. ${person}`, entry, hole: null }];
    if (holes === null) return without("no scan read the dependencies, so nothing is known of it");
    const found = holes.filter((hole) => takenBy(hole, [entry]) !== undefined);
    if (found.length === 0) return without("the scan does not find it any more, and its entry can leave the profile");
    return found.map((hole) => ({ text: `${holeSaid(hole)}. ${person}`, entry, hole }));
  });
}

/** A hole in one line: `lodash 4.17.20, GHSA-35jh-r3h4-6jhm (high): corrected in 4.17.21`. */
export function holeSaid({ package: name, version, names, gravity, corrected, seen }: Hole): string {
  const way = corrected.length > 0 ? `corrected in ${corrected.join(", ")}` : "no version corrects it";
  return `${name} ${version}, ${names[0]} (${gravity}): ${way}${seen === undefined ? "" : `. ${seen}`}`;
}

/** Whether the scan and the host speak of one thing: one package of one ecosystem, by one of the names of the hole. */
const isSame = (hole: Hole, warning: Warning): boolean =>
  (warning.ecosystem === "" || family(warning.ecosystem) === family(hole.ecosystem)) &&
  isOnePackage(hole.package, warning.package, hole.ecosystem) &&
  hole.names.some((name) => warning.names.includes(name));

/**
 * The holes that the scan of the folder found and those that the host warns of on the default branch, each once, with who
 * saw it: what both saw has the versions that either names, and the graver severity. The host does not say which version
 * the project holds. `scanned` is null where the scan read nothing, and `warnings` where the host did not say them.
 */
export function togetherWith(scanned: Hole[] | null, warnings: Warning[] | null, host: string): Hole[] {
  const found = (scanned ?? []).map((hole) => {
    const here = "osv-scanner finds it in this folder";
    if (warnings === null) return { ...hole, seen: here };
    const same = warnings.filter((warning) => isSame(hole, warning));
    const there = same.length > 0 ? `${host} warns of it on the default branch` : `${host} has no open warning of it`;
    return {
      ...hole,
      names: inOrder([...hole.names, ...same.flatMap(({ names }) => names)]),
      gravity: same.reduce((gravest, { gravity }) => graver(gravest, gravity), hole.gravity),
      corrected: [...new Set([...hole.corrected, ...same.flatMap(({ corrected }) => corrected)])],
      seen: `${here}, and ${there}`,
    };
  });
  const alone = scanned === null ? "" : ", and osv-scanner does not find it in this folder";
  const others = (warnings ?? [])
    .filter((warning) => !(scanned ?? []).some((hole) => isSame(hole, warning)))
    .map((warning) => ({
      ...warning,
      version: "unknown",
      names: inOrder(warning.names),
      seen: `${host} warns of it on the default branch${alone}`,
    }));
  return [...found, ...others];
}
