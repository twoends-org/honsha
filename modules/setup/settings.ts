// What a project's profile says of the standard: the points that the person gave up.

import { asObject, isObject } from "../../base/json.ts";
import type { Settings } from "../../base/module.ts";
import { isLine, type Key, ONE_LINE, settingsIn } from "../../base/profile.ts";
import { mergedProfile, type Project } from "../../base/project.ts";

const POINTS_OFF: Key<Record<string, string>> = {
  default: {},
  isValid: (value) =>
    isObject(value) && Object.entries(value).every(([name, why]) => /^[A-Za-z]{1,40}$/.test(name) && isLine(why)),
  expected: `an object that gives, under the name of a point of the standard, why the person gave it up, ${ONE_LINE}`,
};

export const KEYS = {
  pointsOff: POINTS_OFF,
};

/** A record, so that the compiler refuses one that lacks a setting. */
const EACH_OF_THE_HOST: Record<keyof Settings, true> = {
  squash: true,
  deletion: true,
  history: true,
  pullRequest: true,
  warnings: true,
};

/** In the order in which they are said. */
export const OF_THE_HOST = Object.keys(EACH_OF_THE_HOST) as (keyof Settings)[];

function givesUp(merged: string, name: string): boolean {
  try {
    return Object.hasOwn(asObject(asObject(JSON.parse(merged)).pointsOff), name);
  } catch {
    return false;
  }
}

interface GivenUp {
  off: Record<string, string>;
  /** The settings of the host that are still asked for, since the default branch does not give them up. */
  unmerged: Set<string>;
}

/**
 * A setting of the host is given up only once the default branch says so: `honsha host apply` then leaves it unset, and
 * anyone who can push may have written what another branch says. Where that branch holds no profile yet, as in a join,
 * the folder's counts.
 */
export function givenUp({ root, profile }: Project): GivenUp {
  const { pointsOff } = settingsIn(profile, KEYS);
  const ofTheHost = OF_THE_HOST.filter((name) => Object.hasOwn(pointsOff, name));
  if (ofTheHost.length === 0) return { off: pointsOff, unmerged: new Set() };
  const merged = mergedProfile(root, profile.defaultBranch);
  const unmerged = new Set<string>(ofTheHost.filter((name) => merged !== null && !givesUp(merged, name)));
  return { off: Object.fromEntries(Object.entries(pointsOff).filter(([name]) => !unmerged.has(name))), unmerged };
}

export const unmergedLines = ({ unmerged }: Pick<GivenUp, "unmerged">): string[] =>
  unmerged.size === 0
    ? []
    : [
        `unknown  what \`pointsOff\` in honsha.json gives up here of the host's settings (${[...unmerged].map((name) => `\`${name}\``).join(", ")}): it counts once the default branch has it too, and till then each is treated as any other`,
      ];
