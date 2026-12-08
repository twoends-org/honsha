// The reports of a project's last assessments. It is apart from what the hook of every message loads, which has no
// use for an assessment.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { KIND, lastAssessment, type Kind } from "./assessment.ts";
import { git } from "./git.ts";

/** The file as the default branch holds it, or null: there is no such branch, no such file, or no repository. */
function merged(root: string, defaultBranch: string, file: string): string | null {
  try {
    // The whole name of the branch, which a tag of its name cannot stand for, and the path from the project's folder.
    return git(root, "show", `refs/heads/${defaultBranch}:./${file}`);
  } catch {
    return null;
  }
}

function inFolder(root: string, file: string): string | null {
  const path = join(root, file);
  return existsSync(path) ? readFileSync(path, "utf8") : null;
}

/**
 * The day that a text gives as the one of its assessment, or "" where it gives none: it is no report, or its date is
 * no day of the calendar, which says nothing of when it was made. Any day comes after "".
 */
function dayIn(text: string | null): string {
  const date = text === null ? undefined : lastAssessment(text)?.date;
  return date === undefined || Number.isNaN(Date.parse(date)) ? "" : date;
}

/**
 * The text of the project's last report of each kind, or null where it holds none: of the report in the folder and
 * the one on the default branch, the one of the later day. Neither place is enough alone. A branch cut before an
 * assessment was merged does not hold its report; and where the merge is made on the host, the default branch of
 * this machine does not hold it either until it is brought up, while the branch of the assessment does.
 */
export function lastReports(root: string, defaultBranch: string): Record<Kind, string | null> {
  const report = (kind: Kind): string | null => {
    const here = inFolder(root, KIND[kind].report);
    const there = merged(root, defaultBranch, KIND[kind].report);
    return dayIn(there) > dayIn(here) ? there : here;
  };
  return { security: report("security"), quality: report("quality") };
}
