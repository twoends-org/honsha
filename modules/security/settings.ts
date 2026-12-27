// What a project's profile says of its security.

import { isObject } from "../../base/json.ts";
import { assessmentDaysKey, isInside, isLine, type Key, ONE_LINE, settingsIn } from "../../base/profile.ts";
import type { Project } from "../../base/project.ts";

/** A known vulnerability that the person took, since no version corrects it or the project cannot take that version. */
export interface AcceptedVulnerability {
  /** A name of the vulnerability, as the scanner's report gives it: `GHSA-…`, `CVE-…`. */
  id: string;
  /** The package that has it, at any version. */
  package: string;
  /** Why the person took it. */
  accepted: string;
}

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
  /** The project's own sensitive paths, beside those that the plugin knows by itself. */
  sensitivePaths: SENSITIVE_PATHS,
  /** How many days an assessment of the whole project's security stays current. */
  securityAssessmentDays: assessmentDaysKey(30),
  acceptedVulnerabilities: ACCEPTED_KEY,
};

export const settingsOf = ({ profile }: Pick<Project, "profile">) => settingsIn(profile, KEYS);
