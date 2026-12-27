// A project's profile, `honsha.json`: the few facts that the plugin cannot know by itself. The keys that hold for the
// whole plugin are here, and each module gives its own. Every key is optional, so that a new key of a later version
// breaks no project; a key that the plugin does not know is refused, so that a typo is not silently ignored.

import { readFileSync } from "node:fs";
import { join, posix, win32 } from "node:path";
import { isObject, parseObject, shownKey } from "./json.ts";
import type { Module } from "./module.ts";
import { holdsProfile, installed, type Installed, PROFILE_FILE } from "./paths.ts";
import { allModules } from "./registry.ts";
import { slashes } from "./text.ts";

/**
 * The form that this version of the plugin writes a project's files in, the profile and what the modules keep in the
 * repository. A change of the form counts one more, and comes with the command that takes a project there, which nothing
 * needs before. A version reads the form before its own too, so that a project is taken there by a change of its own.
 */
export const FORMAT = 1;

/** A key of the profile, whose values are as its default. */
export interface Key<Value = unknown> {
  default: Value;
  isValid(value: unknown): boolean;
  /** What a valid value is, after "must be". */
  expected: string;
}

/**
 * What a project can give a model and an effort of its own: `plan`, the session of a work until its plan is approved;
 * `code`, the same session from there on, and the whole of a quick work, which has no plan; `review`, the plugin's
 * reviewers and assessors.
 */
export const ACTIVITIES = ["plan", "code", "review"] as const;
export type Activity = (typeof ACTIVITIES)[number];

/** What an activity is at, by the names that the platform gives a model and an effort: no model is the session's. */
export interface Setting {
  model?: string;
  effort: string;
}

/**
 * The profile as it was read: the keys of the base, and beside them those of every module, each checked and with its
 * default. A module reads its own by `settingsIn`, typed as it declares them.
 */
export interface Profile {
  /** The form of the plugin's files in the project. One that says none is of the first. */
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
  /** The model and the effort of each activity. What a profile leaves unsaid of one is the default's, part by part. */
  activities: Record<Activity, Setting>;
  /** The names of the modules that the person turned off. */
  modulesOff: string[];
}

const isText = (value: unknown): boolean => typeof value === "string" && value.trim() !== "";
/**
 * The characters that end a line, move a terminal or turn the text after them around. A text that a command prints or
 * hands on as it is, as a check's command or the person's words, holds none: else a project's file could write whole
 * lines into what the plugin says.
 */
const NOT_IN_A_LINE = /[\p{Cc}\p{Cf}\u2028\u2029]/u;
/** A text that a command prints as it is: not empty, and on one line. */
export const isLine = (value: unknown): boolean => isText(value) && !NOT_IN_A_LINE.test(value as string);
export const ONE_LINE = "on one line, with no control or format character";
/** The key of a list of commands that run in `sh`, in order. */
export const COMMANDS: Key<string[]> = {
  default: [],
  isValid: (value) => Array.isArray(value) && value.every(isLine),
  expected: `a list of commands, each ${ONE_LINE}`,
};
/** The key of a number of days. */
export const daysKey = (days: number): Key<number> => ({
  default: days,
  isValid: (value) => Number.isInteger(value) && (value as number) > 0,
  expected: "a whole number of days, 1 or more",
});

/** For how many days an assessment is current, or 0 where the project asks for none, as one that holds no code. */
export const assessmentDaysKey = (days: number): Key<number> => ({
  default: days,
  isValid: (value) => Number.isInteger(value) && (value as number) >= 0,
  expected: "a whole number of days, or 0 for no assessment",
});

/**
 * A path that stays in the repository. The profile is one file for every machine of the project, so a path that is
 * absolute on any system is refused on all.
 */
export const isInside = (value: unknown): boolean =>
  isText(value) &&
  !posix.isAbsolute(value as string) &&
  !win32.isAbsolute(value as string) &&
  !(value as string).split(/[\\/]/).includes("..");

/**
 * How long the two names may be that a profile gives to the start context, which a test holds under its limit with
 * both at their longest: a longer name here asks for a shorter context there.
 */
export const BRANCH_LIMIT = 30;
export const LANGUAGE_LIMIT = 10;
/** A branch's name that the plugin may say to a session: plain and short, so that it is no sentence. */
export const isBranchName = (value: unknown): value is string =>
  typeof value === "string" && value.length <= BRANCH_LIMIT && /^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(value);
/** What `isBranchName` takes, in words, for whoever gave a name that it refuses. */
export const BRANCH_NAME = `a branch name of letters, digits, \`.\`, \`_\`, \`/\` and \`-\`, ${BRANCH_LIMIT} at most, that begins with a letter or a digit`;

const SETTING_LIMIT = 100;
/**
 * A model's or an effort's name, which a command says to a session and the platform is given as it is: plain, so that
 * it is no sentence and no option of a command. Which names there are is the platform's to say: a list of them here
 * would refuse the ones that a later version of it brings.
 */
const isSettingName = (value: unknown): boolean =>
  typeof value === "string" && value.length <= SETTING_LIMIT && /^[A-Za-z0-9][A-Za-z0-9._:/@[\]-]*$/.test(value);

/** Some of the activities, each with a model, an effort, both or neither, and nothing else. */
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

/** What `provider` may name: a host that the plugin knows, another one, or none. */
const providersOf = (modules: Module[]): string[] => [
  ...modules.filter(({ host }) => host !== undefined).map(({ name }) => name),
  "other",
  "none",
];

/** The keys of the base, given the modules that can be turned off. */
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
    // The language and the branch are told to a session in the plugin's own voice, when it starts: they are plain
    // names and short, so that a profile cannot write a sentence there.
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
  };
};

/** Every key of the profile: the base's, and those of every module, whether it is on or off. */
function keysOf(modules: Module[]): Record<string, Key> {
  return Object.assign({}, baseKeys(modules), ...modules.map((module) => module.keys ?? {})) as Record<string, Key>;
}

/** What a profile holds of a module's keys, typed by what the module declares of each. */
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

/**
 * What to do about a key that this plugin does not know, which a mistyped name gives and a later version of the plugin
 * too. Nothing goes on until the profile is read, so who corrects it is said; and the commit that runs, with the way to
 * a later one, where the folder of the plugin tells them.
 */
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
 * Reads a profile's text. Throws one error that names every problem, so that the person corrects them in one go.
 * `plugin` is the copy of the plugin that runs, which the error names where a key is not known.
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
  // What is checked above is a part of each activity at most: the defaults complete it.
  const said = (given.activities ?? {}) as Partial<Record<Activity, Partial<Setting>>>;
  const complete = (activity: Activity): Setting => ({ ...defaults.activities[activity], ...said[activity] });
  return {
    ...defaults,
    ...given,
    activities: { plan: complete("plan"), code: complete("code"), review: complete("review") },
  };
}

/**
 * The text of a folder's profile, read where `holdsProfile` says that the folder holds one, and so through no
 * symbolic link: a folder is found by its profile first, and this refuses the one that became a link since.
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
 * The keys that the guards stand on, each read alone and whatever else the profile holds: a profile that another key
 * makes invalid must not switch them off. Where it names no branch, or one that is no branch's name, the branch is
 * `main`. Where it names no host, there is none; where what it names is wrong, as `GitHub` for `github`, the host is null:
 * it is not known. Null for a text that is no JSON. What is wrong with the profile is said by the commands that read it
 * whole.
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
