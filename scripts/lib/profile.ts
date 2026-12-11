// A project's profile, `honsha.json`: the few facts that the plugin cannot know by itself. Every key is optional, so
// that a new key of a later version breaks no project; a key that the plugin does not know is refused, so that a typo
// is not silently ignored.

import { readFileSync } from "node:fs";
import { join, posix, win32 } from "node:path";
import { PROFILE_FILE } from "./paths.ts";

export type Provider = "github" | "other" | "none";

/** A known vulnerability of a dependency that the person took, since no version that the project can take corrects it. */
export interface AcceptedVulnerability {
  /** A name of the vulnerability, as the scanner's report gives it: `GHSA-…`, `CVE-…`. */
  id: string;
  /** The package that has it, at any version. */
  package: string;
  /** The person's words. */
  accepted: string;
}

export interface Profile {
  /** The language of the project's documents, as a tag: `en`, `it`. */
  language: string;
  defaultBranch: string;
  /** Where the repository is hosted: it decides whether a change ends in a pull request. */
  provider: Provider;
  /** The commands that check the project, in order. */
  verify: string[];
  /** The paths whose changes the security reviewer always reads. */
  sensitivePaths: string[];
  /** How many days a security assessment of the whole project stays current. */
  securityAssessmentDays: number;
  /** How many days an assessment of the quality of the whole project's code stays current. */
  qualityAssessmentDays: number;
  /** Whether anyone can read the repository: where they can, the findings of a security assessment are not committed. */
  public: boolean;
  /**
   * The coverage report, in LCOV, that a command of `verify` writes, as a path from the root; empty where the lines
   * that a work adds are not held to a coverage.
   */
  coverageReport: string;
  /** How many in a hundred of the lines that a work adds, among those that the report counts, the tests must run. */
  coverageMinimum: number;
  /**
   * The vulnerable dependencies that the person took. A work that brings in one that is not here is not reviewed and
   * does not close: the session writes an entry on the person's yes, and never by itself.
   */
  acceptedVulnerabilities: AcceptedVulnerability[];
}

export function defaultProfile(): Profile {
  return {
    language: "en",
    defaultBranch: "main",
    provider: "none",
    verify: [],
    sensitivePaths: [],
    securityAssessmentDays: 30,
    qualityAssessmentDays: 90,
    public: false,
    coverageReport: "",
    coverageMinimum: 90,
    acceptedVulnerabilities: [],
  };
}

const isText = (value: unknown): boolean => typeof value === "string" && value.trim() !== "";
/**
 * How long the two names may be that a profile gives to the start context, which a test holds under its limit with
 * both at their longest: a longer name here asks for a shorter context there.
 */
export const BRANCH_LIMIT = 30;
export const LANGUAGE_LIMIT = 10;
/** A branch's name that the plugin may say to a session: plain and short, so that it is no sentence. */
export const isBranchName = (value: unknown): value is string =>
  typeof value === "string" && value.length <= BRANCH_LIMIT && /^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(value);
const isTextList = (value: unknown): boolean => Array.isArray(value) && value.every(isText);
const isDays = (value: unknown): boolean => Number.isInteger(value) && (value as number) > 0;
/**
 * A path that stays in the repository: the plugin removes the report of an earlier run that it finds there. The
 * profile is one file for every machine of the project, so a path that is absolute on any system is refused on all.
 */
const isInside = (value: unknown): boolean =>
  isText(value) &&
  !posix.isAbsolute(value as string) &&
  !win32.isAbsolute(value as string) &&
  !(value as string).split(/[\\/]/).includes("..");

/**
 * A path that a changed file can be under, as git names files: from the root, with `/`, and as it is written. The
 * entries are compared and not matched, so a pattern would name nothing, and the security reviewer would silently
 * never be called for what the person meant.
 */
const isListedPath = (value: unknown): boolean =>
  isInside(value) && !/[*?\\]/.test(value as string) && !/^\.?\//.test(value as string);

const ACCEPTED_KEYS = ["accepted", "id", "package"];

/** An entry with its three keys and no other: a key that is misspelt is not silently ignored here either. */
function isAccepted(value: unknown): boolean {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const entry = value as Record<string, unknown>;
  return (
    Object.keys(entry).toSorted().join() === ACCEPTED_KEYS.join() && ACCEPTED_KEYS.every((key) => isText(entry[key]))
  );
}

/** For each key, what a valid value is and how to say it to the person. */
const CHECKS: { [Key in keyof Profile]: [(value: unknown) => boolean, string] } = {
  // The language and the branch are told to a session in the plugin's own voice, when it starts: they are plain
  // names and short, so that a profile cannot write a sentence there.
  language: [
    (value) =>
      typeof value === "string" && value.length <= LANGUAGE_LIMIT && /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(value),
    `a language tag, such as "en" or "it", of ${LANGUAGE_LIMIT} signs at most`,
  ],
  defaultBranch: [
    isBranchName,
    `a branch name of letters, digits, \`.\`, \`_\`, \`/\` and \`-\`, ${BRANCH_LIMIT} at most, that begins with a letter or a digit`,
  ],
  provider: [(value) => value === "github" || value === "other" || value === "none", '"github", "other" or "none"'],
  verify: [isTextList, "a list of commands"],
  sensitivePaths: [
    (value) => Array.isArray(value) && value.every(isListedPath),
    "a list of paths, each a file or a folder from the repository's root, written with `/` as git names it: no pattern is read, `*` and `?` included",
  ],
  securityAssessmentDays: [isDays, "a whole number of days, 1 or more"],
  qualityAssessmentDays: [isDays, "a whole number of days, 1 or more"],
  public: [(value) => typeof value === "boolean", "true or false"],
  coverageReport: [
    (value) => value === "" || isInside(value),
    "the path of a file, from the repository's root and inside it, or empty where there is none",
  ],
  coverageMinimum: [
    (value) => typeof value === "number" && value > 0 && value <= 100,
    "a number of lines in a hundred, over 0 and 100 at most",
  ],
  acceptedVulnerabilities: [
    (value) => Array.isArray(value) && value.every(isAccepted),
    'a list of {"id", "package", "accepted"}: a name of the vulnerability, the package that has it, and the person\'s words',
  ],
};

/** Reads a profile's text. Throws one error that names every problem, so that the person corrects them in one go. */
export function parseProfile(text: string): Profile {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (error) {
    throw new Error(`${PROFILE_FILE} is not valid JSON: ${(error as Error).message}`, { cause: error });
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    throw new Error(`${PROFILE_FILE} must hold one JSON object`);
  }
  const given = data as Record<string, unknown>;
  const problems: string[] = [];
  for (const [key, value] of Object.entries(given)) {
    if (!Object.hasOwn(CHECKS, key)) {
      // The key's name is the repository's text, and this error is told to a session: only a plain word is repeated.
      const named = /^\w{1,40}$/.test(key) ? `"${key}"` : "a key whose name is no plain word";
      problems.push(`${named} is not a key of the profile: correct its name, or take it out`);
      continue;
    }
    const [isValid, expected] = CHECKS[key as keyof Profile];
    if (!isValid(value)) problems.push(`"${key}" must be ${expected}`);
  }
  if (problems.length > 0) throw new Error(`${PROFILE_FILE}: ${problems.join("; ")}`);
  return { ...defaultProfile(), ...(given as Partial<Profile>) };
}

export function readProfile(root: string): Profile {
  return parseProfile(readFileSync(join(root, PROFILE_FILE), "utf8"));
}

/**
 * The default branch that the profile names, read alone and whatever else the profile holds. The guards stand on it,
 * and a profile that another key makes invalid must not switch them off: where it names no branch, or one that is no
 * branch's name, or cannot be read at all, the branch is the default's. What is wrong with the profile is said by the
 * commands that read it whole.
 */
export function defaultBranchOf(root: string): string {
  try {
    const data: unknown = JSON.parse(readFileSync(join(root, PROFILE_FILE), "utf8"));
    const named = (data as { defaultBranch?: unknown } | null)?.defaultBranch;
    if (isBranchName(named)) return named;
  } catch {
    // The default's, below.
  }
  return defaultProfile().defaultBranch;
}
