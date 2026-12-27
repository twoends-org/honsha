// The work that is open on the branch, with its file.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { kindIn } from "../../base/files.ts";
import { git } from "../../base/git.ts";
import { shownBranch } from "../../base/text.ts";
import { askedChanges, isApproved, nameOfBranch, WORK_FOLDER } from "./work-file.ts";

export interface CurrentWork {
  /** `0007-add-login`: the name of the file, without its extension, and of the branch, without its prefix. */
  name: string;
  branch: string;
  /** The work's file, from the project's root, with forward slashes. */
  path: string;
  text: string;
}

export function currentWork(root: string): CurrentWork {
  const branch = git(root, "branch", "--show-current") ?? "";
  const name = nameOfBranch(branch);
  if (name === null)
    throw new Error(
      `${branch === "" ? "this" : shownBranch(branch)} is no work's branch: a work is opened with \`honsha work new\``,
    );
  const path = `${WORK_FOLDER}/${name}.md`;
  const kind = kindIn(root, path);
  if (kind === "link") {
    throw new Error(
      `${path} is a symbolic link, or lies behind one, and it is the file of this branch's work, which is read through none, since a link that a repository holds may lead out of it: stop and tell the person`,
    );
  }
  if (kind !== "file") throw new Error(`${path} is missing, and it is the file of this branch's work`);
  return { name, branch, path, text: readFileSync(join(root, path), "utf8") };
}

interface SinceApproval {
  /** The first commit whose file holds an approved plan, abbreviated. */
  commit: string;
  changes: string[];
}

/**
 * Null where the work asks what it asked when its plan was approved, or has no approved plan. The approval is read from
 * git's history, so that the author cannot reword the criteria to fit what was built without the person and the
 * reviewers seeing it.
 */
export function sinceApproval(root: string, base: string, work: CurrentWork): SinceApproval | null {
  const commits = git(root, "log", "--reverse", "--format=%H", `${base}..HEAD`, "--", work.path) ?? "";
  for (const commit of commits.split("\n").filter((each) => each !== "")) {
    const then = git(root, "show", `${commit}:${work.path}`);
    if (then === null || !isApproved(then)) continue;
    const changes = askedChanges(then, work.text);
    return changes.length === 0 ? null : { commit: commit.slice(0, 7), changes };
  }
  return null;
}
