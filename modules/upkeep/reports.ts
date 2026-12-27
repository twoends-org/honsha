// The reports of a project's last assessments, and who makes one.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { kindIn } from "../../base/files.ts";
import { git } from "../../base/git.ts";
import type { Assessor } from "../../base/module.ts";
import type { Project } from "../../base/project.ts";
import { modulesOn } from "../../base/registry.ts";
import { lastAssessment, type LastAssessment } from "./assessment.ts";

/** Security's first: what it finds weighs the most. */
export const assessorsOn = ({ profile }: Pick<Project, "profile">): Assessor[] =>
  modulesOn(profile)
    .flatMap(({ assessors }) => assessors ?? [])
    .toSorted((one, other) => Number(other.confidential) - Number(one.confidential));

/** Null where there is no such branch, no such file or no repository. */
function merged(root: string, defaultBranch: string, file: string): string | null {
  try {
    // The whole name of the branch, which a tag of its name cannot stand for.
    return git(root, "show", `refs/heads/${defaultBranch}:${file}`);
  } catch {
    return null;
  }
}

/**
 * A report behind a symbolic link is none: the start of a session reads the reports unasked, and a link that a
 * repository holds may lead out of it.
 */
const inFolder = (root: string, file: string): string | null =>
  kindIn(root, file) === "file" ? readFileSync(join(root, file), "utf8") : null;

/** "" where the text is no report: any day comes after it. */
const dayIn = (text: string | null): string => (text === null ? null : lastAssessment(text))?.date ?? "";

export interface Standing {
  assessor: Assessor;
  last: (LastAssessment & { text: string }) | null;
}

/** Whether that commit holds the report of the same assessment, whatever was written in it since. */
export function heldAt(root: string, commit: string, { assessor, last }: Standing): boolean {
  const then = lastAssessment(git(root, "show", `${commit}:${assessor.report}`) ?? "");
  return (
    then !== null &&
    last !== null &&
    then.date === last.date &&
    then.commit === last.commit &&
    then.change === last.change
  );
}

/**
 * Of the folder's report and the default branch's, the one of the later day. A branch cut before an assessment was
 * merged lacks its report, and a merge on the host reaches this machine's default branch only once that is brought up.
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
