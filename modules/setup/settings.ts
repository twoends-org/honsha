// What a project's profile says of the standard: the points that the person gave up.

import { asObject, isObject } from "../../base/json.ts";
import type { Settings } from "../../base/module.ts";
import { isLine, type Key, ONE_LINE, settingsIn } from "../../base/profile.ts";
import { defaultOfOrigin, mergedProfile, type Project } from "../../base/project.ts";

const POINTS_OFF: Key<Record<string, string>> = {
  default: {},
  isValid: (value) =>
    isObject(value) && Object.entries(value).every(([name, why]) => /^[A-Za-z]{1,40}$/.test(name) && isLine(why)),
  expected: `an object that gives, under the name of a point of the standard, why the person gave it up, ${ONE_LINE}`,
};

export const KEYS = {
  /** The points of the standard that the person gave up, each with the reason: `honsha doctor` proposes them no more. */
  pointsOff: POINTS_OFF,
};

/** The points of the standard that are settings of the host. */
const OF_THE_HOST: readonly (keyof Settings)[] = ["squash", "deletion", "history", "pullRequest", "warnings"];

/** Whether a profile that was merged gives the point up too. One that cannot be read gives none up. */
function givesUp(merged: string, name: string): boolean {
  try {
    return Object.hasOwn(asObject(asObject(JSON.parse(merged)).pointsOff), name);
  } catch {
    return false;
  }
}

/** What the person gave up of the standard. */
interface GivenUp {
  /** The points, each with the reason. */
  off: Record<string, string>;
  /** The settings of the host that are still asked for, since the default branch does not give them up. */
  unmerged: Set<string>;
}

/**
 * A setting of the host is given up only once the default branch says so, as a module is off: the person's own `honsha
 * host apply` leaves it unset by this, and what a branch alone says anyone who pushed there may have written. The branch is the one
 * that the profile names and the one that origin does, since a branch may name itself. In a project that is joining,
 * neither holds a profile yet, and the folder's says it.
 */
export function givenUp({ root, profile }: Project): GivenUp {
  const { pointsOff } = settingsIn(profile, KEYS);
  const ofTheHost = OF_THE_HOST.filter((name) => Object.hasOwn(pointsOff, name));
  if (ofTheHost.length === 0) return { off: pointsOff, unmerged: new Set() };
  const branches = new Set([profile.defaultBranch, defaultOfOrigin(root) ?? profile.defaultBranch]);
  const merged = [...branches].flatMap((branch) => mergedProfile(root, branch) ?? []);
  const unmerged = new Set<string>(ofTheHost.filter((name) => !merged.every((text) => givesUp(text, name))));
  return { off: Object.fromEntries(Object.entries(pointsOff).filter(([name]) => !unmerged.has(name))), unmerged };
}

/** The line on the settings of the host that this folder's profile gives up and that are still asked for, or none. */
export const unmergedLines = ({ unmerged }: Pick<GivenUp, "unmerged">): string[] =>
  unmerged.size === 0
    ? []
    : [
        `unknown  what \`pointsOff\` in honsha.json gives up here of the host's settings (${[...unmerged].map((name) => `\`${name}\``).join(", ")}): it counts once the default branch has it too, and till then each is treated as any other`,
      ];
