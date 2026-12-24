// What a project's profile says of its security.

import { isInside, isLine, type Key, ONE_LINE } from "../../base/profile.ts";
import type { Project } from "../../base/project.ts";

/** A known vulnerability that the person took, since no version corrects it or the project cannot take that version. */
export interface AcceptedVulnerability {
  /** A name of the vulnerability, as the scanner's report gives it: `GHSA-…`, `CVE-…`. */
  id: string;
  /** The package that has it, at any version. */
  package: string;
  /** The person's words. */
  accepted: string;
}

interface SecuritySettings {
  /** The project's own sensitive paths, beside those that the plugin knows by itself. */
  sensitivePaths: string[];
  /** How many days an assessment of the whole project's security stays current. */
  securityAssessmentDays: number;
  acceptedVulnerabilities: AcceptedVulnerability[];
}

export const settingsOf = ({ profile }: Project): SecuritySettings => profile as unknown as SecuritySettings;

/**
 * A path that a changed file can be under, as git names files: from the root, with `/`, and as it is written. The
 * entries are compared and not matched, so a pattern would name nothing, and the security reviewer would silently
 * never be called for what the person meant.
 */
export const isListedPath = (value: unknown): boolean =>
  isInside(value) && !/[*?\\]/.test(value as string) && !/^\.?\//.test(value as string);

const ACCEPTED_KEYS = ["accepted", "id", "package"];

/** An entry with its three keys and no other: a key that is misspelt is not silently ignored here either. */
function isAccepted(value: unknown): boolean {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const entry = value as Record<string, unknown>;
  return (
    Object.keys(entry).toSorted().join() === ACCEPTED_KEYS.join() && ACCEPTED_KEYS.every((key) => isLine(entry[key]))
  );
}

export const ACCEPTED_KEY: Key = {
  default: [],
  isValid: (value) => Array.isArray(value) && value.every(isAccepted),
  expected: `a list of {"id", "package", "accepted"}: a name of the vulnerability, the package that has it, and the person's words, each ${ONE_LINE}`,
};
