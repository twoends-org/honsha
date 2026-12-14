// The scans of one work: its own commits for secrets, at every review and before every close, and the project's
// dependencies for known vulnerabilities, where it changes a file that names them. A secret blocks the work, in every
// lane, and so does a vulnerability that the work brings in with a dependency, until a version corrects it or the
// person takes it; one that the project held before the work blocks nothing, since a project often holds some.

import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mustGit, tryGit } from "../lib/git.ts";
import { stateFolder, type Project } from "../lib/project.ts";
import { isDependencyFile, scanDependencies, scanLine, scanSecrets, type ScanResult } from "../lib/scan.ts";
import { broughtIn, holeSaid, readHoles, takenBy } from "../lib/vulnerabilities.ts";
import { deleteFolder } from "../lib/worktrees.ts";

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
 * Reads for secrets the commits that the work adds to its base, as `workBase` gives it. What the history held before
 * is the project's assessment to find: a work answers for its own commits.
 */
export function workSecrets(root: string, base: string, work: string): WorkSecrets {
  const result = scanSecrets(root, scansFolder(root, work), { commits: `${base}..HEAD` });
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

export interface WorkDependencies {
  result: ScanResult;
  /** What the scan says to whoever runs the command, where it does not block. */
  line: string;
  /** Why the work cannot go on, or null where it brings in no vulnerability that the person did not take. */
  problem: string | null;
  /** What the scan says of what the work brings in, to the reviewers and in the work's `Verification`. */
  said: string;
  /** The vulnerabilities that the work brings in and the person took, for the reviewers, one line each. */
  taken: string[];
}

/** What scans the dependencies of a folder: OSV-Scanner, and another in the tests. */
export type Scan = (root: string, folder: string) => ScanResult;

/**
 * Scans the project's dependencies as they were at `base`, in a copy of that commit that is removed afterwards. No
 * hook of the project runs for the copy.
 */
function scanBefore(root: string, base: string, folder: string, scan: Scan): ScanResult {
  const tree = mkdtempSync(join(tmpdir(), "honsha-before-"));
  try {
    mustGit(root, "-c", `core.hooksPath=${join(tree, ".no-hooks")}`, "worktree", "add", "--detach", tree, base);
    return scan(tree, folder);
  } finally {
    // The copy's folder goes first, as a work's worktree does, and git then forgets the worktree: Git for Windows's
    // own removal of a folder that is there follows a junction out of it. Where git does not know the copy by this
    // path, the prune forgets it, its folder being gone.
    deleteFolder(tree);
    tryGit(root, "worktree", "remove", tree);
    tryGit(root, "worktree", "prune");
  }
}

const unknown = (when: string, { detail, log }: ScanResult): string =>
  `osv-scanner did not run to its end on the project's dependencies ${when}, so nothing is known (${detail}): \`${log}\``;

const HOW_TO_TAKE =
  "Take a version that corrects each. One that no version corrects, or whose correction this work cannot take, is " +
  "the person's alone to take: stop and give it to them as it is here, with what you recommend. On their yes, and " +
  "never before, add it to `acceptedVulnerabilities` in honsha.json, as " +
  '{"id": "<its name>", "package": "<the package>", "accepted": "<their words>"}, and commit';

/**
 * The scan of the project's dependencies, where the work changes a file that names them, and null where it changes
 * no such file. They are scanned as they are with the change and, where that finds a vulnerability, as they were at
 * `base`: the work answers for what it brings in, which is corrected or taken by the person before anyone reads it.
 */
export function workDependencies(
  { root, profile }: Project,
  base: string,
  work: string,
  changed: string[],
  scan: Scan = scanDependencies,
): WorkDependencies | null {
  if (!changed.some(isDependencyFile)) return null;
  const folder = scansFolder(root, work);
  const result = scan(root, folder);
  const passed = (said: string, taken: string[] = []): WorkDependencies => {
    return { result, line: `passed   osv-scanner: ${said}`, problem: null, said, taken };
  };
  const blocked = (problem: string): WorkDependencies => ({ result, line: "", problem, said: "", taken: [] });
  if (result.state === "missing") {
    const said = "not installed, so nothing read the dependencies that the work changes";
    const line = `skipped  osv-scanner is ${said} (\`honsha doctor\` says how to install it)`;
    return { result, line, problem: null, said, taken: [] };
  }
  if (result.state === "nothing") {
    const said = `${result.detail}, so nothing read the dependencies that the work changes`;
    return { result, line: `skipped  osv-scanner: ${said}`, problem: null, said, taken: [] };
  }
  if (result.state === "failed") return blocked(unknown("as the work leaves them", result));
  if (result.state !== "findings" || result.log === null) return passed(result.detail);

  const before = scanBefore(root, base, join(folder, "before"), scan);
  if (before.state === "failed" || before.state === "missing")
    return blocked(unknown("as they were before the work", before));
  const held =
    before.state === "findings" && before.log !== null ? readHoles(readFileSync(before.log, "utf8"), before.log) : [];
  const brought = broughtIn(held, readHoles(readFileSync(result.log, "utf8"), result.log));
  const open = brought.filter((hole) => takenBy(hole, profile.acceptedVulnerabilities) === undefined);
  if (open.length > 0) {
    const count = `${open.length} known vulnerabilit${open.length === 1 ? "y" : "ies"}`;
    return blocked(
      `the work brings in ${count} with its dependencies, by osv-scanner (\`${result.log}\`):\n` +
        `${open.map((hole) => `  ${holeSaid(hole)}`).join("\n")}\n${HOW_TO_TAKE}`,
    );
  }
  if (brought.length === 0)
    return passed("the work brings in no known vulnerability: the project held before it all that the scan found");
  const taken = brought.map((hole) => {
    return `${holeSaid(hole)}. The person: ${takenBy(hole, profile.acceptedVulnerabilities)?.accepted}`;
  });
  const names = brought.map((hole) => `${hole.package} ${hole.names[0]}`).join(", ");
  return passed(`the work brings in what the person took in the profile, and nothing else: ${names}`, taken);
}

/** How the scan of the dependencies ended, as a line of the work's `Verification`. */
export function dependenciesVerified({ said }: WorkDependencies): string {
  return `- osv-scanner: ${said}`;
}

/** The scans of a work as the lines of a review's pack. */
export function packedScans(secrets: WorkSecrets, dependencies: WorkDependencies | null): string[] {
  if (dependencies === null) return [scanLine(secrets.result)];
  const { result, said, taken } = dependencies;
  return [
    scanLine(secrets.result),
    scanLine(result),
    ...(result.state === "findings" ? [`dependencies: ${said}`] : []),
    ...taken.map((each) => `brought in by the work, and taken by the person: ${each}`),
  ];
}
