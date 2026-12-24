// The packages that a report of OSV-Scanner names, where it was asked for all of them, and what changed between two
// such reports: which packages were added, taken away or are at another version, those that another one brings in
// among them. It tells names and versions alone: a package that comes from another place at the same version is no
// difference here.

import type { Package } from "../../base/module.ts";
import { shownName } from "../../base/text.ts";

/** The versions of each package in each file, under a key that is the package's and the file's. */
function versionsOf(packages: Package[]): Map<string, { of: Package; versions: Set<string> }> {
  const held = new Map<string, { of: Package; versions: Set<string> }>();
  for (const each of packages) {
    const key = JSON.stringify([each.file, each.ecosystem, each.name]);
    const known = held.get(key) ?? { of: each, versions: new Set() };
    known.versions.add(each.version);
    held.set(key, known);
  }
  return held;
}

const versionsShown = (versions: Set<string>): string =>
  [...versions]
    .toSorted()
    .map((version) => (version === "" ? "of no version" : shownName(version)))
    .join(", ");

const line = (word: string, { file, ecosystem, name }: Package, versions: string): string =>
  `${word.padEnd(9)}${shownName(name)} ${versions} (${shownName(ecosystem)}), in ${shownName(file)}`;

/**
 * What differs from one list of packages to the other, a line for each package of each file: `added`, then `changed`
 * where the file holds it at other versions, then `removed`. A file is the unit: a package that one lockfile held
 * already and another now holds too is added to that one. The names are a file's text, and each is shown on one line.
 */
export function packageLines(before: Package[], after: Package[]): string[] {
  const [had, has] = [versionsOf(before), versionsOf(after)];
  const added = [...has].filter(([key]) => !had.has(key));
  const removed = [...had].filter(([key]) => !has.has(key));
  const changed = [...has].flatMap(([key, { of, versions }]) => {
    const was = versionsShown(had.get(key)?.versions ?? versions);
    const is = versionsShown(versions);
    return was === is ? [] : [line("changed", of, `${was} -> ${is}`)];
  });
  return [
    ...added.map(([, { of, versions }]) => line("added", of, versionsShown(versions))),
    ...changed,
    ...removed.map(([, { of, versions }]) => line("removed", of, versionsShown(versions))),
  ];
}
