// The gates that a change passes before its review, while its reviewers read and before its end, whichever modules give
// them. One function runs them for every step, so that all pass a change through the same gates, in the same order, and
// stop it in the same words. The end passes a change through all of them again: what a database of vulnerabilities knows
// changes with no commit. A gate whose answer the same files cannot change may keep it, and says so itself.

import { changedFiles } from "./change.ts";
import type { Change, Gate } from "./module.ts";
import type { Log, Project } from "./project.ts";
import { forgetRead } from "./programs.ts";
import { modulesOn } from "./registry.ts";

/** Before anyone reads the change, while the reviewers read it, or as it ends. */
type Step = "before" | "meanwhile" | "end";

const isOf = (step: Step, gate: Gate): boolean => {
  if (step === "end") return true;
  if (gate.atEnd === true) return false;
  return (step === "meanwhile") === (gate.meanwhile !== undefined);
};

const gatesOf = ({ profile }: Project, step: Step): Gate[] =>
  modulesOn(profile)
    .flatMap((module) => module.gates ?? [])
    .filter((gate) => isOf(step, gate))
    .toSorted((one, other) => one.order - other.order);

/** What the gates that a change passed say of it. */
export interface Gates {
  /** For the reviewers, one line each. */
  packed: string[];
  /** For the record of what was verified, one item each. */
  proves: string[];
}

/** What the gates that run while the reviewers read hold the change to, one line each: none where no such gate is on. */
export const heldMeanwhile = (project: Project): string[] =>
  gatesOf(project, "meanwhile").flatMap((gate) => gate.meanwhile?.(project) ?? []);

/**
 * Runs the gates of a step. It stops at the first that fails, and gives what it found as `problem`; each that passes says
 * so in a line. Whoever ran them looks again at what they were run on, and git is then asked again, though each gate took
 * what it had kept and started nothing.
 */
export function runGates(project: Project, change: Change, step: Step, log: Log): Gates & { problem: string | null } {
  try {
    return runEach(project, change, step, log);
  } finally {
    forgetRead();
  }
}

function runEach(project: Project, change: Change, step: Step, log: Log): Gates & { problem: string | null } {
  const changed = changedFiles(project.root, change);
  const passed: Gates = { packed: [], proves: [] };
  for (const gate of gatesOf(project, step)) {
    const found = gate.run(project, change, changed, log);
    if (found === null) continue;
    if (found.problem !== null) return { ...passed, problem: found.problem };
    if (found.line !== "") log(found.line);
    passed.packed.push(...found.packed);
    passed.proves.push(...found.proves);
  }
  return { ...passed, problem: null };
}

/** The same where a gate that fails stops the command, after `stopped`, which says what cannot go on. */
export function passGates(
  project: Project,
  change: Change,
  step: Exclude<Step, "meanwhile">,
  stopped: string,
  log: Log,
): Gates {
  const { problem, ...passed } = runGates(project, change, step, log);
  if (problem !== null) throw new Error(`${stopped}: ${problem}`);
  return passed;
}
