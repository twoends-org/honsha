// The known vulnerabilities of the dependencies: those that a report of OSV-Scanner names, those that a change brings
// in, those that the person took, and those that the repository's host warns of.

import { asList, asObject, asText, type Json, parseObject } from "../../base/json.ts";
import type { Warning } from "../../base/module.ts";
import { asCode, asData, cut } from "../../base/text.ts";
import type { AcceptedVulnerability } from "./settings.ts";
import { graver, gravityOf, type Gravity } from "./scan.ts";

export interface Hole {
  package: string;
  ecosystem: string;
  version: string;
  /** What the databases call the hole: the first is the name that is said. */
  names: string[];
  gravity: Gravity;
  /** Who found it, and where. */
  seen?: string;
  /** The versions that correct it, and none where the database names none. */
  corrected: string[];
}

const texts = (value: unknown): string[] => asList(value).map(asText).filter(Boolean);

/** An ecosystem without what some add after its name: `Debian:12` is Debian. */
const family = (ecosystem: string): string => ecosystem.split(":")[0] ?? "";

/**
 * A lockfile, the database, the host and the person may each write a name with other capitals, and one of PyPI with
 * another sign between its words too.
 */
function isOnePackage(one: string, other: string, ecosystem: string): boolean {
  const plain = (name: string): string =>
    family(ecosystem) === "PyPI" ? name.toLowerCase().replace(/[-_.]+/g, "-") : name.toLowerCase();
  return plain(one) === plain(other);
}

/** A range of `GIT` holds commits, and names no version. */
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

const isMalicious = (id: string): boolean => id.startsWith("MAL-");

/** A malicious package is known by that name alone, whatever the severity, so it comes first. */
function inOrder(names: string[]): string[] {
  const given = [...new Set(names)];
  return [...given.filter(isMalicious), ...given.filter((id) => !isMalicious(id))];
}

/**
 * A hole is one of a package's `groups`, or one entry where the report has no groups, and the same one in two files is
 * one hole. Throws on a report that is no JSON object, with its file and where it breaks, and none of its text.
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

/** Another version of a package with the same hole brings nothing in. */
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

export function takenBy(hole: Hole, accepted: AcceptedVulnerability[]): AcceptedVulnerability | undefined {
  return accepted.find(
    (entry) =>
      isOnePackage(entry.package, hole.package, hole.ecosystem) &&
      hole.names.some((name) => name.toLowerCase() === entry.id.toLowerCase()),
  );
}

/** `holes` is null where no scan read the dependencies. */
export const acceptedSaid = (accepted: AcceptedVulnerability[], holes: Hole[] | null): string[] =>
  acceptedStand(accepted, holes).map(({ text }) => text);

/** `hole` is null where no scan finds it, or none read the dependencies. */
interface Accepted {
  text: string;
  entry: AcceptedVulnerability;
  hole: Hole | null;
}

export function acceptedStand(accepted: AcceptedVulnerability[], holes: Hole[] | null): Accepted[] {
  return accepted.flatMap((entry) => {
    const person = `The person: ${asCode(entry.accepted)}`;
    const named = `${asCode(entry.id)} in ${asCode(entry.package)}`;
    const without = (text: string): Accepted[] => [{ text: `${named}: ${text}. ${person}`, entry, hole: null }];
    if (holes === null) return without("no scan read the dependencies, so nothing is known of it");
    const found = holes.filter((hole) => takenBy(hole, [entry]) !== undefined);
    if (found.length === 0) return without("the scan does not find it any more, and its entry can leave the profile");
    return found.map((hole) => ({ text: `${holeSaid(hole)}. ${person}`, entry, hole }));
  });
}

export const nameSaid = ({ names }: Hole): string => asData(names[0] ?? "");

export function holeSaid(hole: Hole): string {
  const { package: name, version, gravity, corrected, seen } = hole;
  const way = corrected.length > 0 ? `corrected in ${corrected.map(asData).join(", ")}` : "no version corrects it";
  return `${asCode(`${cut(name)} ${cut(version)}`)}, ${nameSaid(hole)} (${gravity}): ${way}${seen === undefined ? "" : `. ${seen}`}`;
}

/** An empty `ecosystem` is one that is not known, and tells no two apart. */
const isSame = (hole: Hole, warning: Warning): boolean =>
  (warning.ecosystem === "" || family(warning.ecosystem) === family(hole.ecosystem)) &&
  isOnePackage(hole.package, warning.package, hole.ecosystem) &&
  hole.names.some((name) => warning.names.includes(name));

/**
 * `scanned` is null where the scan read nothing, and `warnings` where the host did not say them. The host does not say
 * which version the project holds.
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
