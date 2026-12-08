// The reports of a project's last assessments, as its files hold them. It is apart from what the hook of every message
// loads, which has no use for an assessment.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { KIND, type Kind } from "./assessment.ts";

/**
 * The text of the project's last report of each kind, or null where it holds none. It is read from the files as they
 * stand, and so from the branch that is checked out: a branch cut before an assessment was merged does not hold it.
 */
export function lastReports(root: string): Record<Kind, string | null> {
  const report = (kind: Kind): string | null => {
    const file = join(root, KIND[kind].report);
    return existsSync(file) ? readFileSync(file, "utf8") : null;
  };
  return { security: report("security"), quality: report("quality") };
}
