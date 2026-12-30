// A project's profile, `honsha.json`: the keys of the whole plugin are here, and each module gives its own. Every key
// is optional, so that a new one breaks no project, and one that the plugin does not know is refused, so that a typo is
// not silently ignored.

import { readFileSync } from "node:fs";
import { join, posix, win32 } from "node:path";
import { isObject, parseObject, shownKey } from "./json.ts";
import type { Module } from "./module.ts";
import { holdsProfile, installed, type Installed, PROFILE_FILE } from "./paths.ts";
import { allModules } from "./registry.ts";
import { slashes } from "./text.ts";

/**
 * The form of the files that the plugin keeps in a project, the profile among them. A change of the form counts one
 * more and comes with the command that takes a project there, and the form before is still read, so that a project
 * moves by a change of its own.
 */
export const FORMAT = 1;

export interface Key<Value = unknown> {
  default: Value;
  isValid(value: unknown): boolean;
  /** What a valid value is, after "must be". */
  expected: string;
}

/**
 * What a project can give a model and an effort of its own: `plan` is the session of a work until its plan is approved,
 * `code` the same session from there on and the whole of a quick work, `review` the plugin's reviewers and assessors.
 */
export const ACTIVITIES = ["plan", "code", "review"] as const;
export type Activity = (typeof ACTIVITIES)[number];

/** Both are the platform's own names; without a `model`, the session's is used. */
export interface Setting {
  model?: string;
  effort: string;
}

/**
 * As it is read, a profile also holds the keys of every module, which this type does not show: a module reads its own
 * by `settingsIn`.
 */
export interface Profile {
  /** As `FORMAT`: a profile that says none is of the first. */
  format: number;
  /** The language of the project's documents, as a tag: `en`, `it`. */
  language: string;
  defaultBranch: string;
  /**
   * Where the repository is kept: the module of its host, `other` where the plugin has none for it, or `none`. It
   * decides whether a change is pushed and proposed.
   */
  provider: string;
  /**
   * Whether anyone can read the repository, or null where nobody said: where they can, what was found of its security is
   * not committed.
   */
  public: boolean | null;
  /** What the file leaves unsaid of an activity is the default's, part by part. */
  activities: Record<Activity, Setting>;
  modulesOff: string[];
  /** Commands that bring what was merged or published to where it is used. */
  publish: string[];
}

const isText = (value: unknown): boolean => typeof value === "string" && value.trim() !== "";
/**
 * What ends a line, moves a terminal or turns the text after it around: with one of these a project's file could write
 * whole lines into what the plugin says.
 */
const NOT_IN_A_LINE = /[\p{Cc}\p{Cf}\u2028\u2029]/u;
export const isLine = (value: unknown): boolean => isText(value) && !NOT_IN_A_LINE.test(value as string);
export const ONE_LINE = "on one line, with no control or format character";
/** The key of a list of commands that run in `sh`, in order. */
export const COMMANDS: Key<string[]> = {
  default: [],
  isValid: (value) => Array.isArray(value) && value.every(isLine),
  expected: `a list of commands, each ${ONE_LINE}`,
};
export const daysKey = (days: number): Key<number> => ({
  default: days,
  isValid: (value) => Number.isInteger(value) && (value as number) > 0,
  expected: "a whole number of days, 1 or more",
});

export const assessmentDaysKey = (days: number): Key<number> => ({
  default: days,
  isValid: (value) => Number.isInteger(value) && (value as number) >= 0,
  expected: "a whole number of days, or 0 for no assessment",
});

/**
 * A path that is absolute on any system is refused on all, since the profile is one file for every machine of the
 * project.
 */
export const isInside = (value: unknown): boolean =>
  isText(value) &&
  !posix.isAbsolute(value as string) &&
  !win32.isAbsolute(value as string) &&
  !(value as string).split(/[\\/]/).includes("..");

/**
 * The start context holds both names, and a test holds it under its limit with both at their longest: a longer name
 * here asks for a shorter context there.
 */
export const BRANCH_LIMIT = 30;
export const LANGUAGE_LIMIT = 10;
/** A branch's name that the plugin may say to a session: plain and short, so that it is no sentence. */
export const isBranchName = (value: unknown): value is string =>
  typeof value === "string" && value.length <= BRANCH_LIMIT && /^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(value);
export const BRANCH_NAME = `a branch name of letters, digits, \`.\`, \`_\`, \`/\` and \`-\`, ${BRANCH_LIMIT} at most, that begins with a letter or a digit`;

const SETTING_LIMIT = 100;
/**
 * Plain, since a session is told it and the platform is given it as it is: it can be no sentence and no option of a
 * command. A list of the names would refuse those that a later version of the platform brings.
 */
const isSettingName = (value: unknown): boolean =>
  typeof value === "string" && value.length <= SETTING_LIMIT && /^[A-Za-z0-9][A-Za-z0-9._:/@[\]-]*$/.test(value);

function isActivities(value: unknown): boolean {
  if (!isObject(value)) return false;
  return Object.entries(value).every(
    ([activity, setting]) =>
      (ACTIVITIES as readonly string[]).includes(activity) &&
      isObject(setting) &&
      Object.entries(setting).every(([part, name]) => (part === "model" || part === "effort") && isSettingName(name)) &&
      // The platform starts an agent on a model by its short name alone, and refuses the whole one.
      (activity !== "review" || setting.model === undefined || /^[A-Za-z]+$/.test(setting.model as string)),
  );
}

// The plugin names no model. The files of its agents ask for the effort of `review` too: a test holds them to it.
const DEFAULT_ACTIVITIES: Record<Activity, Setting> = {
  plan: { effort: "high" },
  code: { effort: "high" },
  review: { effort: "xhigh" },
};

const providersOf = (modules: Module[]): string[] => [
  ...modules.filter(({ host }) => host !== undefined).map(({ name }) => name),
  "other",
  "none",
];

const baseKeys = (modules: Module[]): Record<keyof Profile, Key> => {
  const names = modules
    .filter((module) => module.always !== true && module.host === undefined)
    .map((module) => module.name);
  const providers = providersOf(modules);
  return {
    format: {
      default: 1,
      isValid: (value) => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= FORMAT,
      expected:
        `a whole number from 1 to ${FORMAT}, the forms of its files that this plugin knows: a later one is of a later ` +
        "version of the plugin, which the person takes with `claude plugin update honsha@honsha` in a shell",
    },
    // Plain and short for the same reason as `isBranchName`: a session is told both in the plugin's own voice.
    language: {
      default: "en",
      isValid: (value) =>
        typeof value === "string" && value.length <= LANGUAGE_LIMIT && /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(value),
      expected: `a language tag, such as "en" or "it", of ${LANGUAGE_LIMIT} signs at most`,
    },
    defaultBranch: { default: "main", isValid: isBranchName, expected: BRANCH_NAME },
    provider: {
      default: "none",
      isValid: (value) => providers.includes(value as string),
      expected: `one of ${providers.map((each) => `"${each}"`).join(", ")}`,
    },
    public: {
      default: null,
      isValid: (value) => value === null || typeof value === "boolean",
      expected: "true or false, or null where nobody said",
    },
    activities: {
      default: DEFAULT_ACTIVITIES,
      isValid: isActivities,
      expected: `an object that gives ${ACTIVITIES.map((each) => `\`${each}\``).join(", ")}, or some of them, each an object with a \`model\`, an \`effort\`, both or neither: a name of letters, digits and \`. _ : / @ [ ] -\`, ${SETTING_LIMIT} signs at most, that begins with a letter or a digit. The \`model\` of \`review\` is a short name, of letters alone: an agent starts on no other`,
    },
    modulesOff: {
      default: [],
      isValid: (value) =>
        Array.isArray(value) && new Set(value).size === value.length && value.every((name) => names.includes(name)),
      expected: `a list of the modules that are off, each once, among ${names.join(", ")}`,
    },
    publish: COMMANDS,
  };
};

function keysOf(modules: Module[]): Record<string, Key> {
  return Object.assign({}, baseKeys(modules), ...modules.map((module) => module.keys ?? {})) as Record<string, Key>;
}

export function settingsIn<Keys extends Record<string, Key>>(
  profile: Profile,
  keys: Keys,
): { [Name in keyof Keys]: Keys[Name]["default"] } {
  const held: Record<string, unknown> = { ...profile };
  // Each was checked by its own key as the profile was read.
  return Object.fromEntries(Object.keys(keys).map((name) => [name, held[name]])) as ReturnType<typeof settingsIn<Keys>>;
}

export function defaultProfile(modules = allModules()): Profile {
  const defaults = Object.entries(keysOf(modules)).map(([name, key]) => [name, structuredClone(key.default)]);
  return Object.fromEntries(defaults) as unknown as Profile;
}

/** `plugin` is null where the plugin's folder does not say which commit runs. */
export function unknownKeyAdvice(plugin: Installed | null): string {
  const later =
    plugin === null
      ? "tell the person: `honsha doctor` says which commit of the plugin runs, and from where"
      : `tell the person, who takes that version with \`claude plugin update ${plugin.name}\` in a shell, for the sessions that start after: this one runs at commit ${plugin.commit}`;
  return (
    "Correct the name of a key that this plugin does not know, or take it out: in an open change as a part of it, and " +
    "otherwise ask the person to do it by hand, since none begins until the profile is read. Where a later version " +
    `of the plugin wrote the key, ${later}`
  );
}

/**
 * Throws one error that names every problem, so that the person corrects them in one go. `plugin` is the copy that
 * runs, which the error names where a key is not known.
 */
export function parseProfile(text: string, plugin = installed(), modules = allModules()): Profile {
  const given = parseObject(text, PROFILE_FILE, "with the keys of the profile");
  const keys = keysOf(modules);
  const problems: string[] = [];
  let unknown = false;
  for (const [name, value] of Object.entries(given)) {
    const key = Object.hasOwn(keys, name) ? keys[name] : undefined;
    if (key === undefined) {
      problems.push(`${shownKey(name)} is not a key of the profile`);
      unknown = true;
    } else if (!key.isValid(value)) problems.push(`"${name}" must be ${key.expected}`);
  }
  if (problems.length > 0) {
    throw new Error(`${PROFILE_FILE}: ${problems.join("; ")}${unknown ? `. ${unknownKeyAdvice(plugin)}` : ""}`);
  }
  const defaults = defaultProfile(modules);
  const said = (given.activities ?? {}) as Partial<Record<Activity, Partial<Setting>>>;
  const complete = (activity: Activity): Setting => ({ ...defaults.activities[activity], ...said[activity] });
  return {
    ...defaults,
    ...given,
    activities: { plan: complete("plan"), code: complete("code"), review: complete("review") },
  };
}

/**
 * Reads through no symbolic link, which may lead out of the repository: a folder is found by its profile first, and
 * this refuses one that became a link since.
 */
export function profileText(root: string): string {
  if (!holdsProfile(root)) {
    throw new Error(
      `${slashes(root)} holds no ${PROFILE_FILE} that is a file: one that is a symbolic link is no profile, since a link that a repository holds may lead out of it`,
    );
  }
  return readFileSync(join(root, PROFILE_FILE), "utf8");
}

export function readProfile(root: string): Profile {
  return parseProfile(profileText(root));
}

/** The modules that a profile's text turns off, whatever else it holds: none where it cannot be read. */
export function offIn(text: string): string[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return [];
  }
  const named = isObject(data) ? data.modulesOff : undefined;
  return Array.isArray(named) ? named.filter((each) => typeof each === "string") : [];
}

/**
 * What a profile's text says of how a change is read and of who reads the repository, each key read alone: what is
 * wrong or left out is the key's default.
 */
export function readingIn(text: string): Pick<Profile, "public"> & { review: Setting } {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    data = null;
  }
  const { public: said, activities } = isObject(data) ? data : {};
  const { review } = isActivities(activities) ? (activities as { review?: Partial<Setting> }) : {};
  return {
    public: typeof said === "boolean" ? said : null,
    review: { ...DEFAULT_ACTIVITIES.review, ...review },
  };
}

/**
 * The keys that the guards stand on, each read alone: a profile that another key makes invalid must not switch them
 * off. Null for a text that is no JSON; a null `provider` is a host that is not known, since what the profile names is
 * wrong, as `GitHub` for `github`.
 */
export function guardedIn(
  text: string,
): (Pick<Profile, "defaultBranch" | "modulesOff"> & { provider: string | null }) | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  const { defaultBranch, provider = "none" } = isObject(data) ? data : {};
  return {
    defaultBranch: isBranchName(defaultBranch) ? defaultBranch : "main",
    modulesOff: offIn(text),
    provider: providersOf(allModules()).find((each) => each === provider) ?? null,
  };
}
