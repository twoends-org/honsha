// The scans of one work: its own commits for secrets, at every review and before every close, and the lockfiles that
// it changes for vulnerable dependencies, for the reviewers. A secret blocks the work, in every lane; a vulnerable
// dependency is the security reviewer's to judge, since a lockfile often holds some that the work did not bring in.

import { join } from "node:path";
import { git } from "../lib/git.ts";
import { stateFolder } from "../lib/project.ts";
import { isLockfile, scanDependencies, scanLine, scanSecrets, type ScanResult } from "../lib/scan.ts";

function scansFolder(root: string, work: string): string {
  return join(stateFolder(root), "scans", work);
}

export interface WorkSecrets {
  result: ScanResult;
  /** What the scan says to whoever runs the command, where it does not block. */
  line: string;
  /** Why the work cannot go on, or null where the scan found nothing or could not be made. */
  problem: string | null;
}

/**
 * Reads for secrets the commits that the work adds to the default branch. What the history held before is the
 * project's assessment to find: a work answers for its own commits.
 */
export function workSecrets(root: string, defaultBranch: string, work: string): WorkSecrets {
  const base = git(root, "merge-base", defaultBranch, "HEAD");
  const result = scanSecrets(root, scansFolder(root, work), { commits: base === null ? undefined : `${base}..HEAD` });
  if (result.state === "clean") return { result, line: `passed   gitleaks: ${result.detail}`, problem: null };
  if (result.state === "missing") {
    const line =
      "skipped  gitleaks is not installed, so nothing read the work's commits for secrets (`honsha doctor` says how to install it)";
    return { result, line, problem: null };
  }
  if (result.state === "failed") {
    const problem = `gitleaks did not run to its end on the work's commits, so nothing is known (${result.detail}): \`${result.log}\``;
    return { result, line: "", problem };
  }
  const problem =
    `gitleaks found a secret in the work's commits (${result.detail}): \`${result.log}\`. A secret that was committed is ` +
    "compromised, and a later commit does not take it out of the branch: stop and tell the person, who has it changed " +
    "where it is used and decides how its commit leaves the branch. Where it is no secret, the person alone decides to " +
    "silence the scanner for it: the finding's `Fingerprint`, from that file, on a line of `.gitleaksignore`";
  return { result, line: "", problem };
}

/** How the scan for secrets ended, as a line of the work's `Verification`. */
export function secretsVerified({ result }: WorkSecrets): string {
  return result.state === "clean"
    ? `- gitleaks: ${result.detail}`
    : "- gitleaks: not installed, so nothing read the work's commits for secrets";
}

/** The audit of each lockfile among the paths that the work changes: none where it changes no lockfile. */
export function workAudits(root: string, work: string, changed: string[]): ScanResult[] {
  const lockfiles = changed.filter(isLockfile);
  return lockfiles.length === 0 ? [] : scanDependencies(root, scansFolder(root, work), lockfiles);
}

/** The scans of a work as the lines of a review's pack. */
export function packedScans(secrets: WorkSecrets, audits: ScanResult[]): string[] {
  return [secrets.result, ...audits].map(scanLine);
}
