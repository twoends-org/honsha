// The scans of one change: its own commits for secrets, at every review and before its end, and the project's
// dependencies for known vulnerabilities, where it changes a file that names them. A secret blocks the work, in every
// lane, and so does a vulnerability that the change brings in with a dependency, until a version corrects it or the
// person takes it; one that the project held before the change stops nothing, since a project often holds some.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isDependencyFile } from "../../base/manifests.ts";
import type { Change, Passed } from "../../base/module.ts";
import { type Project, stateFolder } from "../../base/project.ts";
import { treeAt } from "../../base/worktrees.ts";
import { scanDependencies, scanLine, type ScanResult, scanSecrets } from "./scan.ts";
import { settingsOf } from "./settings.ts";
import { broughtIn, holeSaid, readHoles, takenBy } from "./vulnerabilities.ts";

/** Where what the scanners printed of a change is kept. */
const scansFolder = (root: string, change: Change): string => join(stateFolder(root), "scans", change.name);

const stopped = (problem: string): Passed => ({ line: "", problem, packed: [], proves: [] });

/**
 * Reads for secrets the commits that a change adds to its base. What the history held before is the project's
 * assessment to find: a change answers for its own commits. The scan is another in the tests.
 */
export function secretsGate(root: string, change: Change, scan = scanSecrets): Passed {
  const result = scan(root, scansFolder(root, change), { commits: `${change.base}..HEAD` });
  const packed = [scanLine(result)];
  if (result.state === "clean") {
    const said = `gitleaks: ${result.detail}`;
    return { line: `passed   ${said}`, problem: null, packed, proves: [said] };
  }
  if (result.state === "partial") {
    // The diffs of a change ask for the same git, and stop the commands before this: nothing goes on without it.
    return stopped(
      `gitleaks could not read all of the change's commits: ${result.detail}. \`honsha doctor\` says how to update git`,
    );
  }
  if (result.state === "missing") {
    const said = "not installed, so nothing read the change's commits for secrets";
    const line = `skipped  gitleaks is ${said} (\`honsha doctor\` says how to install it)`;
    return { line, problem: null, packed, proves: [`gitleaks: ${said}`] };
  }
  if (result.state === "failed") {
    return stopped(
      `gitleaks did not run to its end on the change's commits, so nothing is known (${result.detail}): \`${result.log}\``,
    );
  }
  return stopped(
    `gitleaks found a secret in the change's commits (${result.detail}): \`${result.log}\`. A secret that was committed is ` +
      "compromised, and a later commit does not take it out of the branch: stop and tell the person, who has it changed " +
      "where it is used and decides how its commit leaves the branch. Where it is no secret, the person alone decides to " +
      "silence the scanner for it: the finding's `Fingerprint`, from that file, on a line of `.gitleaksignore`",
  );
}

/** What scans the dependencies of a folder: OSV-Scanner, and another in the tests. */
export type Scan = (root: string, folder: string) => ScanResult;

const unknown = (when: string, { detail, log }: ScanResult): string =>
  `osv-scanner did not run to its end on the project's dependencies ${when}, so nothing is known (${detail}): \`${log}\``;

const HOW_TO_TAKE =
  "Take the smallest version that corrects each; for one that another package brings in, that package's first. One that no version corrects, or whose " +
  "correction this change cannot take, is the person's alone to take: stop and give it to them as it is here, with what " +
  "you recommend. On their yes, and never before, add it to `acceptedVulnerabilities` in honsha.json, as " +
  '{"id": "<its name>", "package": "<the package>", "accepted": "<their words>"}, and commit';

const proves = (said: string): string[] => [`osv-scanner: ${said}`];

/**
 * The scan of the project's dependencies, where the change touches a file that names them, and null where it touches
 * no such file. They are scanned as they are with the change and, where that finds a vulnerability, as they were at
 * the change's base: it answers for what it brings in, which is corrected or taken by the person before anyone reads it.
 */
export function vulnerabilitiesGate(
  project: Project,
  change: Change,
  changed: string[],
  scan: Scan = scanDependencies,
): Passed | null {
  const { root } = project;
  const { acceptedVulnerabilities } = settingsOf(project);
  if (!changed.some(isDependencyFile)) return null;
  const folder = scansFolder(root, change);
  const result = scan(root, folder);
  const passed = (said: string, taken: string[] = []): Passed => ({
    line: `passed   osv-scanner: ${said}`,
    problem: null,
    packed: [
      scanLine(result),
      ...(result.state === "findings" ? [`dependencies: ${said}`] : []),
      ...taken.map((each) => `brought in by the change, and taken by the person: ${each}`),
    ],
    proves: proves(said),
  });
  if (result.state === "missing") {
    const said = "not installed, so nothing read the dependencies that the change touches";
    const line = `skipped  osv-scanner is ${said} (\`honsha doctor\` says how to install it)`;
    return { line, problem: null, packed: [scanLine(result)], proves: proves(said) };
  }
  if (result.state === "nothing") {
    const said = `${result.detail}, so nothing read the dependencies that the change touches`;
    return { line: `skipped  osv-scanner: ${said}`, problem: null, packed: [scanLine(result)], proves: proves(said) };
  }
  if (result.state === "failed") return stopped(unknown("as the change leaves them", result));
  if (result.state !== "findings" || result.log === null) return passed(result.detail);

  const before = treeAt(root, change.base, (tree) => scan(tree, join(folder, "before")));
  if (before.state === "failed" || before.state === "missing")
    return stopped(unknown("as they were before the change", before));
  const held =
    before.state === "findings" && before.log !== null ? readHoles(readFileSync(before.log, "utf8"), before.log) : [];
  const brought = broughtIn(held, readHoles(readFileSync(result.log, "utf8"), result.log));
  const open = brought.filter((hole) => takenBy(hole, acceptedVulnerabilities) === undefined);
  if (open.length > 0) {
    const count = `${open.length} known vulnerabilit${open.length === 1 ? "y" : "ies"}`;
    return stopped(
      `the change brings in ${count} with its dependencies, by osv-scanner (\`${result.log}\`):\n` +
        `${open.map((hole) => `  ${holeSaid(hole)}`).join("\n")}\n${HOW_TO_TAKE}`,
    );
  }
  if (brought.length === 0)
    return passed("the change brings in no known vulnerability: the project held before it all that the scan found");
  const taken = brought.map((hole) => {
    return `${holeSaid(hole)}. The person: ${takenBy(hole, acceptedVulnerabilities)?.accepted}`;
  });
  const names = brought.map((hole) => `${hole.package} ${hole.names[0]}`).join(", ");
  return passed(`the change brings in what the person took in the profile, and nothing else: ${names}`, taken);
}
