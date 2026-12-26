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
  /** The commands that check the project, in order. */
  verify: COMMANDS,
  /** The commands that check the project once, as a change ends, and that no round of its review waits for, in order. */
  verifyAtEnd: COMMANDS,
  /** The coverage report, in LCOV, that a command of `verify` writes, as a path from the root; empty where none is. */
  coverageReport: COVERAGE_REPORT,
  /** How many of a hundred lines that a change adds the tests have to run. */
  coverageMinimum: COVERAGE_MINIMUM,
  /** How many days an assessment of the quality of the whole project's code stays current. */
  qualityAssessmentDays: assessmentDaysKey(90),
};

export type QualitySettings = ReturnType<typeof settingsOf>;

export const settingsOf = ({ profile }: Pick<Project, "profile">) => settingsIn(profile, KEYS);
