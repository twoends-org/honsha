// What a project's profile says of its checks and of the quality of its code.

import { assessmentDaysKey, COMMANDS, isInside, isLine, type Key, ONE_LINE, settingsIn } from "../../base/profile.ts";
import { mergedValue, type Project } from "../../base/project.ts";
import { asCode, asPath } from "../../base/text.ts";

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

const shown = (value: string | number | string[], as: (text: string) => string): string => {
  const each = [value].flat().filter((one) => one !== "");
  return each.length === 0 ? "nothing" : each.map((one) => as(String(one))).join(", ");
};

/**
 * Where a commit is checked otherwise than the merged profile says, one line for each key. The commit's own counts,
 * since what it holds may need it, as a script that it renames: so it is said, for whoever reads the change to judge.
 */
export function checkedOtherwise(project: Project): string[] {
  const here = settingsOf(project);
  return (["verify", "coverageReport", "coverageMinimum"] as const).flatMap((name) => {
    const merged = mergedValue<string | number | string[]>(project, name, KEYS[name]);
    if (merged === null || JSON.stringify(merged) === JSON.stringify(here[name])) return [];
    const as = name === "coverageReport" ? asPath : asCode;
    return [
      `\`${name}\` is ${shown(here[name], as)} in this commit's profile, and ${shown(merged, as)} in the merged one`,
    ];
  });
}
