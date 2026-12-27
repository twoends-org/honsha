// What a project's profile says of the standard: the points that the person gave up.

import { isObject } from "../../base/json.ts";
import type { Settings } from "../../base/module.ts";
import { isLine, type Key, ONE_LINE, settingsIn } from "../../base/profile.ts";
import { mergedValue, type Project } from "../../base/project.ts";
import { modulesOn } from "../../base/registry.ts";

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
  checks: true,
  warnings: true,
};

/** In the order in which they are said. */
export const OF_THE_HOST = Object.keys(EACH_OF_THE_HOST) as (keyof Settings)[];

export const awaitedChecks = (project: Project): string[] =>
  modulesOn(project.profile).flatMap(({ awaits }) => awaits?.(project) ?? []);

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
export function givenUp(project: Project): GivenUp {
  const { pointsOff } = settingsIn(project.profile, KEYS);
  const ofTheHost = OF_THE_HOST.filter((name) => Object.hasOwn(pointsOff, name));
  if (ofTheHost.length === 0) return { off: pointsOff, unmerged: new Set() };
  const merged = mergedValue(project, "pointsOff", POINTS_OFF);
  const unmerged = new Set<string>(ofTheHost.filter((name) => merged !== null && !Object.hasOwn(merged, name)));
  return { off: Object.fromEntries(Object.entries(pointsOff).filter(([name]) => !unmerged.has(name))), unmerged };
}

export const unmergedLines = ({ unmerged }: Pick<GivenUp, "unmerged">): string[] =>
  unmerged.size === 0
    ? []
    : [
        `unknown  what \`pointsOff\` in honsha.json gives up here of the host's settings (${[...unmerged].map((name) => `\`${name}\``).join(", ")}): it counts once the default branch has it too, and till then each is treated as any other`,
      ];
