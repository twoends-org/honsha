// What a project's profile says of its checks and of the quality of its code.

import { assessmentDaysKey, COMMANDS, isInside, isLine, type Key, ONE_LINE, settingsIn } from "../../base/profile.ts";
import type { Project } from "../../base/project.ts";

const COVERAGE_REPORT: Key<string> = {
  default: "",
  isValid: (value) => value === "" || (isInside(value) && isLine(value)),
  expected: `the path of a file, from the repository's root and inside it, ${ONE_LINE}, or empty where there is none`,
};

const COVERAGE_MINIMUM: Key<number> = {
  default: 90,
  isValid: (value) => typeof value === "number" && value > 0 && value <= 100,
  expected: "a number of lines in a hundred, over 0 and 100 at most",
};

export const KEYS = {
  verify: COMMANDS,
  /** In LCOV, written by a command of `verify`. */
  coverageReport: COVERAGE_REPORT,
  coverageMinimum: COVERAGE_MINIMUM,
  qualityAssessmentDays: assessmentDaysKey(90),
};

export type QualitySettings = ReturnType<typeof settingsOf>;

export const settingsOf = ({ profile }: Pick<Project, "profile">) => settingsIn(profile, KEYS);
