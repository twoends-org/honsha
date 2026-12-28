// The scans of one change: its own commits for secrets, and the project's dependencies where it changes a file that
// names them. A secret blocks the work in every lane, and so does a vulnerability that the change brings in, until a
// version corrects it or the person takes it.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { mustGitNames } from "../../base/git.ts";
import { isDependencyFile, isPassedOver } from "../../base/manifests.ts";
import type { Change, GateOutcome } from "../../base/module.ts";
import { type Project, stateFolder } from "../../base/project.ts";
import { asCode, asData, shownName } from "../../base/text.ts";
import { treeAt } from "../../base/worktrees.ts";
import { LET_THROUGH, logSaid, scanDependencies, scanLine, type ScanResult, scanSecrets } from "./scan.ts";
import { acceptedBefore, settingsOf } from "./settings.ts";
import { broughtIn, type Hole, holeSaid, nameSaid, readHoles, takenBy } from "./vulnerabilities.ts";

const scansFolder = (root: string, change: Change): string => join(stateFolder(root), "scans", change.name);

const stopped = (problem: string): GateOutcome => ({ line: "", problem, packed: [], proves: [] });

/** Reads the change's own commits alone: what the history held before is the project's assessment to find. */
export function secretsGate(root: string, change: Change, scan = scanSecrets): GateOutcome {
  const result = scan(root, scansFolder(root, change), { commits: `${change.base}..HEAD` });
  const packed = [scanLine(result)];
  if (result.state === "clean") {
    const said = `gitleaks: ${result.detail}`;
    return { line: `passed   ${said}`, problem: null, packed, proves: [said] };
  }
  if (result.state === "partial") {
    return stopped(`gitleaks could not read all of the change's commits: ${result.detail}`);
  }
  if (result.state === "missing") {
    const said = "not installed, so nothing read the change's commits for secrets";
    const line = `skipped  gitleaks is ${said} (\`honsha doctor\` says how to install it)`;
    return { line, problem: null, packed, proves: [`gitleaks: ${said}`] };
  }
  if (result.state === "failed") {
    return stopped(
      `gitleaks did not run to its end on the change's commits, so nothing is known (${result.detail})${logSaid(result.log)}`,
    );
  }
  return stopped(
    `gitleaks found a secret in the change's commits (${result.detail})${logSaid(result.log)}. A secret that was committed is ` +
      "compromised, and a later commit does not take it out of the branch: stop and tell the person, who has it changed " +
      "where it is used and decides how its commit leaves the branch. Where it is no secret, the person alone decides to " +
      `let it through: by ${LET_THROUGH}`,
  );
}

export type Scan = (root: string, folder: string) => ScanResult;

const unknown = (when: string, { detail, log }: ScanResult): string =>
  `osv-scanner did not run to its end on the project's dependencies ${when}, so nothing is known (${detail})${logSaid(log)}`;

const HOW_TO_TAKE =
  "Take the smallest version that corrects each; for one that another package brings in, that package's first. One that no version corrects, or whose " +
  "correction this change cannot take, is the person's alone to take: stop and give it to them as it is here, with what " +
  "you recommend. On their yes, and never before, add it to `acceptedVulnerabilities` in honsha.json, as " +
  '{"id": "<its name>", "package": "<the package>", "accepted": "<why they took it>"}, and commit';

const proves = (said: string): string[] => [`osv-scanner: ${said}`];

const packagesOf = (holes: Hole[]): string =>
  holes.map((hole) => `${asData(hole.package)} ${nameSaid(hole)}`).join(", ");

/** Null where the change touches no file of dependencies. */
export function vulnerabilitiesGate(
  project: Project,
  change: Change,
  changed: string[],
  scan: Scan = scanDependencies,
): GateOutcome | null {
  if (!changed.some(isDependencyFile)) return null;
  const found = scannedChange(project, change, scan);
  const there = new Set(mustGitNames(project.root, "ls-files"));
  const passedOver = changed.filter((path) => isPassedOver(path) && there.has(path));
  if (found.problem !== null || passedOver.length === 0) return found;
  const said = `osv-scanner passes over ${passedOver.map((path) => asCode(shownName(path))).join(", ")}, whose name is not written as the usual one: nothing is known of the packages there`;
  return {
    line: `${found.line}\nunread   ${said}`,
    problem: null,
    packed: [...found.packed, `dependencies: ${said}`],
    proves: [...found.proves, said],
  };
}

/**
 * A vulnerability that the project held before the change stops nothing, since a project often holds some: where the
 * scan finds any, the change's base is scanned too.
 */
function scannedChange(project: Project, change: Change, scan: Scan): GateOutcome {
  const { root } = project;
  const { acceptedVulnerabilities } = settingsOf(project);
  const folder = scansFolder(root, change);
  const result = scan(root, folder);
  const passed = (said: string, taken: string[] = []): GateOutcome => ({
    line: `passed   osv-scanner: ${said}`,
    problem: null,
    packed: [
      scanLine(result),
      ...(result.state === "findings" ? [`dependencies: ${said}`] : []),
      ...taken.map((each) => `brought in by the change, and ${each}`),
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
      `the change brings in ${count} with its dependencies, by osv-scanner (${asCode(result.log)}):\n` +
        `${open.map((hole) => `  ${holeSaid(hole)}`).join("\n")}\n${HOW_TO_TAKE}`,
    );
  }
  if (brought.length === 0)
    return passed("the change brings in no known vulnerability: the project held before it all that the scan found");
  const merged = acceptedBefore(project);
  const added = brought.filter((hole) => takenBy(hole, merged) === undefined);
  const taken = brought.map((hole) => {
    const entry = takenBy(hole, merged);
    return entry === undefined
      ? `accepted by an entry that the change itself adds: ${holeSaid(hole)}. The change gives the reason: ${asCode(takenBy(hole, acceptedVulnerabilities)?.accepted ?? "")}`
      : `accepted by an entry that was merged before it: ${holeSaid(hole)}. The person: ${asCode(entry.accepted)}`;
  });
  const own =
    added.length === 0
      ? ""
      : `. The change itself adds what accepts ${packagesOf(added)}, which counts only where the person said so`;
  return passed(`the change brings in what the profile accepts, and nothing else: ${packagesOf(brought)}${own}`, taken);
}
