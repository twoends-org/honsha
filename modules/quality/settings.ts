// What a project's profile says of its checks and of the quality of its code.

import type { Project } from "../../base/project.ts";

export interface QualitySettings {
  /** The commands that check the project, in order. */
  verify: string[];
  /** The coverage report, in LCOV, that a command of `verify` writes, as a path from the root; empty where none is. */
  coverageReport: string;
  /** How many of a hundred lines that a change adds the tests have to run. */
  coverageMinimum: number;
  /** How many days an assessment of the quality of the whole project's code stays current. */
  qualityAssessmentDays: number;
}

export const settingsOf = ({ profile }: Pick<Project, "profile">): QualitySettings =>
  profile as unknown as QualitySettings;
