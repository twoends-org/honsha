// The reports of a project's last assessments, and who makes one.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { kindIn } from "../../base/files.ts";
import { git } from "../../base/git.ts";
import type { Assessor } from "../../base/module.ts";
import type { Project } from "../../base/project.ts";
import { modulesOn } from "../../base/registry.ts";
import { lastAssessment, type LastAssessment } from "./assessment.ts";

/** The assessors of the modules that are on, security's first: what it finds weighs the most. */
export const assessorsOn = ({ profile }: Pick<Project, "profile">): Assessor[] =>
  modulesOn(profile)
    .flatMap(({ assessors }) => assessors ?? [])
    .toSorted((one, other) => Number(other.confidential) - Number(one.confidential));

/** The file as the default branch holds it, or null: there is no such branch, no such file, or no repository. */
function merged(root: string, defaultBranch: string, file: string): string | null {
  try {
    // The whole name of the branch, which a tag of its name cannot stand for, and the path from the project's folder.
    return git(root, "show", `refs/heads/${defaultBranch}:./${file}`);
  } catch {
    return null;
  }
}

/**
 * The file as the folder holds it, or null where it holds none. A report that a symbolic link leads to is none: the
 * start of a session reads the reports unasked, and a link that a repository holds may lead out of it.
 */
const inFolder = (root: string, file: string): string | null =>
  kindIn(root, file) === "file" ? readFileSync(join(root, file), "utf8") : null;

/** The day that a text gives as the one of its assessment, or "" where it is no report. Any day comes after "". */
const dayIn = (text: string | null): string => (text === null ? null : lastAssessment(text))?.date ?? "";

export interface Standing {
  assessor: Assessor;
  /** The text of the project's last report of this kind, and what it says of itself, or null where it has none. */
  last: (LastAssessment & { text: string }) | null;
}

/**
 * How each kind of assessment stands in a project: of the report in the folder and the one on the default branch, the
 * one of the later day. Neither place is enough alone. A branch cut before an assessment was merged does not hold its
 * report; and where the merge is made on the host, the default branch of this machine does not hold it either until it
 * is brought up, while the branch of the assessment does.
 */
export function standingsOf(project: Project): Standing[] {
  const { root, profile } = project;
  return assessorsOn(project).map((assessor) => {
    const here = inFolder(root, assessor.report);
    const there = merged(root, profile.defaultBranch, assessor.report);
    const text = dayIn(there) > dayIn(here) ? there : here;
    const said = text === null ? null : lastAssessment(text);
    return { assessor, last: text === null || said === null ? null : { ...said, text } };
  });
}
