// What a project's profile says of the publication of its changes.

import { COMMANDS, isLine, type Key, ONE_LINE, settingsIn } from "../../base/profile.ts";
import { mergedValue, type Project } from "../../base/project.ts";
import { modulesOn } from "../../base/registry.ts";

const NAME_SIGNS = 100;

const PUBLISH_CHECKS: Key<string[]> = {
  default: [],
  isValid: (value) =>
    Array.isArray(value) &&
    new Set(value).size === value.length &&
    value.every((name) => isLine(name) && (name as string).length <= NAME_SIGNS),
  expected: `a list of names of checks of the repository's host, each once, of ${NAME_SIGNS} signs at most and ${ONE_LINE}`,
};

export const KEYS = {
  /** Run once the default branch is pushed: they bring what was published to where it is used. */
  publish: COMMANDS,
  /** What the host has to say of the commit before the default branch moves to it. */
  publishChecks: PUBLISH_CHECKS,
};

export const settingsOf = ({ profile }: Pick<Project, "profile">) => settingsIn(profile, KEYS);

export const publishes = ({ profile }: Pick<Project, "profile">): boolean =>
  modulesOn(profile).every(({ unpublished }) => unpublished === undefined);

/** Given at the start of a session, and once more where every publication passes: a session may have begun elsewhere. */
export const OTHERS_FIRST =
  "Publish what others wrote, even in part, or what answers others' words, such as an issue, only on the person's yes to its whole diff.";

const mergedChecks = (project: Project): string[] | null => mergedValue(project, "publishChecks", PUBLISH_CHECKS);

/** A change that takes a check out of the profile is still held to it, until it is published. */
export const checksToPass = (project: Project): string[] => [
  ...new Set([...(mergedChecks(project) ?? []), ...settingsOf(project).publishChecks]),
];

/** The host is held to what was merged alone: a check that a change names, and that never runs, would close the branch. */
export const checksHeld = (project: Project): string[] =>
  publishes(project) ? (mergedChecks(project) ?? settingsOf(project).publishChecks) : [];
