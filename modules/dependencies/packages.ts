// What changed between two reports of OSV-Scanner that name all the packages: which were added, taken away or are at
// another version, the indirect ones too. One that comes from another place at the same version is no difference here.

import type { Package } from "../../base/module.ts";
import { asCode, asData, shownName } from "../../base/text.ts";

/** Whoever makes a branch chooses how long the names of its files are. */
const MOST_SIGNS = 200;

/** Cut in the middle, since the end of a path names the file. */
export const shownFile = (path: string): string =>
  asCode(
    shownName(path.length > MOST_SIGNS ? `${path.slice(0, MOST_SIGNS / 2)}…${path.slice(-MOST_SIGNS / 2)}` : path),
  );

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
    .map((version) => (version === "" ? "of no version" : asData(version)))
    .join(", ");

const line = (word: string, { file, ecosystem, name }: Package, versions: string): string =>
  `${word.padEnd(9)}${asData(name)} ${versions} (${asData(ecosystem)}), in ${shownFile(file)}`;

/** A file is the unit: a package that one lockfile held already and another now holds too is added to that one. */
export function packageLines(before: Package[], after: Package[]): string[] {
  const [had, has] = [versionsOf(before), versionsOf(after)];
  const added = [...has].filter(([key]) => !had.has(key));
  const removed = [...had].filter(([key]) => !has.has(key));
  const changed = [...has].flatMap(([key, { of, versions }]) => {
    const were = had.get(key)?.versions ?? versions;
    // Not as they are shown: two that are cut may look alike.
    if (were.symmetricDifference(versions).size === 0) return [];
    return [line("changed", of, `${versionsShown(were)} -> ${versionsShown(versions)}`)];
  });
  return [
    ...added.map(([, { of, versions }]) => line("added", of, versionsShown(versions))),
    ...changed,
    ...removed.map(([, { of, versions }]) => line("removed", of, versionsShown(versions))),
  ];
}
