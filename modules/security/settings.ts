// What a project's profile says of its security.

import { isObject } from "../../base/json.ts";
import { assessmentDaysKey, isInside, isLine, type Key, ONE_LINE, settingsIn } from "../../base/profile.ts";
import { mergedValue, type Project } from "../../base/project.ts";

export interface AcceptedVulnerability {
  /** As the scanner's report gives it: `GHSA-…`, `CVE-…`. */
  id: string;
  /** The entry holds for it at any version. */
  package: string;
  /** Why the person took it. */
  accepted: string;
}

/**
 * The entries are compared and not matched: a pattern would name nothing, and the security reviewer would silently
 * never be called for what the person meant.
 */
const isListedPath = (value: unknown): boolean =>
  isInside(value) && !/[*?\\]/.test(value as string) && !/^\.?\//.test(value as string);

const ACCEPTED_KEYS = ["accepted", "id", "package"];

/** Any other key is refused, so that a misspelt one is not silently ignored. */
function isAccepted(value: unknown): boolean {
  return (
    isObject(value) &&
    Object.keys(value).toSorted().join() === ACCEPTED_KEYS.join() &&
    ACCEPTED_KEYS.every((key) => isLine(value[key]))
  );
}

const ACCEPTED_KEY: Key<AcceptedVulnerability[]> = {
  default: [],
  isValid: (value) => Array.isArray(value) && value.every(isAccepted),
  expected: `a list of {"id", "package", "accepted"}: a name of the vulnerability, the package that has it, and why the person took it, each ${ONE_LINE}`,
};

const SENSITIVE_PATHS: Key<string[]> = {
  default: [],
  isValid: (value) => Array.isArray(value) && value.every(isListedPath),
  expected:
    "a list of paths, each a file or a folder from the repository's root, written with `/` as git names it: no pattern is read, `*` and `?` included",
};

export const KEYS = {
  sensitivePaths: SENSITIVE_PATHS,
  securityAssessmentDays: assessmentDaysKey(30),
  acceptedVulnerabilities: ACCEPTED_KEY,
};

export const settingsOf = ({ profile }: Pick<Project, "profile">) => settingsIn(profile, KEYS);

/** A change can write an entry for what it brings in: these are the ones that it did not. */
export const acceptedBefore = (project: Project): AcceptedVulnerability[] =>
  mergedValue(project, "acceptedVulnerabilities", ACCEPTED_KEY) ?? [];
