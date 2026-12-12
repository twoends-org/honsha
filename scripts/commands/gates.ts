// The gates that a work's change passes before its review and before its close: no secret in the work's commits, no
// known vulnerability that it brings in with its dependencies, the project's checks, and the coverage of the lines
// that it adds. One function runs them for both steps, so that the two pass a change through the same gates, in the
// same order, and stop it in the same words. The close passes them in every lane, and again after a review: a secret
// is no matter of a change's size, the quick lane has no reviewer to see a line that no test runs, and what the
// database knows of a dependency changes with no commit.

import { mustGit, tryGit } from "../lib/git.ts";
import { PROFILE_FILE } from "../lib/paths.ts";
import type { Log, Project } from "../lib/project.ts";
import type { VerifyRun } from "../lib/verify.ts";
import { REVIEWED } from "../lib/work.ts";
import { verifyAfresh, workCoverage, type WorkCoverage } from "./measures.ts";
import { workDependencies, workSecrets, type Scan, type WorkDependencies, type WorkSecrets } from "./scans.ts";

/** What a gate that fails stops, for each step that passes a change through them. */
const STOPPED = {
  review: "the change cannot be reviewed yet",
  close: "the work cannot be closed yet",
};

/**
 * The change of a work, as the gates are given it: what it touches they read themselves from its base, so that no
 * caller can hand them a list that leaves a file out.
 */
interface Change {
  /** The work's name, as its file's. */
  work: string;
  /** The commit that the work's branch starts from on the default branch. */
  base: string;
}

/**
 * The files that a work's branch changes from its base to a commit, the work's files apart: the gates read this list,
 * and so does the choice of the reviewers. From a base that is known it is known too, and an empty one is a change
 * that touches nothing outside the work's files. A file that moved counts at both its places, so that one taken out of
 * a sensitive path is seen. The profile counts only where the base holds one: the work that makes a project join
 * brings a profile, and changes none. The names are read as git holds them, ended by NUL: otherwise git writes one
 * that holds a double quote, a backslash or a control character in quotes and escapes, and it matches no pattern.
 */
export function changedSince(root: string, base: string, head: string): string[] {
  const listed = mustGit(root, "diff", "--name-only", "--no-renames", "-z", base, head, "--", ...REVIEWED);
  const joining = !tryGit(root, "cat-file", "-e", `${base}:${PROFILE_FILE}`).ok;
  return listed.split("\0").filter((path) => path !== "" && !(joining && path === PROFILE_FILE));
}

/** What each gate found, for the review's pack and the work's `Verification`. */
export interface Gates {
  secrets: WorkSecrets;
  /** How the scan of the dependencies ended, or null where the work changes no file that names them. */
  dependencies: WorkDependencies | null;
  run: VerifyRun;
  /** How many of the lines that the change adds the tests run, or null where the profile names no coverage report. */
  coverage: WorkCoverage | null;
}

/**
 * Passes a work's change through the gates, in this order: the two scans first, since a secret or a vulnerability
 * stops the work whatever else holds, and they take less time than the checks; then the project's checks; then the
 * coverage, which reads the report that the checks write. The first gate that fails stops the step, with what it
 * found; each that passes says so in a line.
 */
export function passGates(project: Project, step: keyof typeof STOPPED, change: Change, log: Log, scan?: Scan): Gates {
  const stop = (problem: string): Error => new Error(`${STOPPED[step]}: ${problem}`);
  const secrets = workSecrets(project.root, project.profile.defaultBranch, change.work);
  if (secrets.problem !== null) throw stop(secrets.problem);
  log(secrets.line);
  const changed = changedSince(project.root, change.base, "HEAD");
  const dependencies = workDependencies(project, change.base, change.work, changed, scan);
  if (dependencies !== null && dependencies.problem !== null) throw stop(dependencies.problem);
  if (dependencies !== null) log(dependencies.line);
  const run = verifyAfresh(project, log);
  if (!run.passed) throw stop("the project's checks fail on this commit. Correct the change until they pass");
  const coverage = workCoverage(project, change.base);
  if (coverage !== null && coverage.problem !== null) throw stop(coverage.problem);
  if (coverage !== null) log(coverage.line);
  return { secrets, dependencies, run, coverage };
}
