// The gates that a change passes before its review, while its reviewers read and before its end, run by one function in
// one order. The end runs them all again, since what a database of vulnerabilities knows changes with no commit.

import { changedFiles } from "./change.ts";
import type { Change, Gate } from "./module.ts";
import type { Log, Project } from "./project.ts";
import { forgetRead } from "./programs.ts";
import { modulesOn } from "./registry.ts";

type Step = "before" | "meanwhile" | "end";

const isOf = (step: Step, gate: Gate): boolean => {
  if (step === "end") return true;
  return (step === "meanwhile") === (gate.meanwhile !== undefined);
};

const gatesOf = ({ profile }: Project, step: Step): Gate[] =>
  modulesOn(profile)
    .flatMap((module) => module.gates ?? [])
    .filter((gate) => isOf(step, gate))
    .toSorted((one, other) => one.order - other.order);

export interface Gates {
  /** For the reviewers, one line each. */
  packed: string[];
  /** For the record of what was verified, one item each. */
  proves: string[];
  /** False too where no gate looks for them. */
  readForSecrets: boolean;
}

export const heldMeanwhile = (project: Project): string[] =>
  gatesOf(project, "meanwhile").flatMap((gate) => gate.meanwhile?.(project) ?? []);

/**
 * Stops at the first gate that fails, whose finding is the `problem`. What was read of git is forgotten after, even
 * where no gate started a program, since the caller looks again at what the gates ran on. `stopAt` is as of `Gate.run`.
 */
export function runGates(
  project: Project,
  change: Change,
  step: Step,
  log: Log,
  stopAt?: string,
): Gates & { problem: string | null } {
  try {
    return runEach(project, change, step, log, stopAt);
  } finally {
    forgetRead();
  }
}

function runEach(
  project: Project,
  change: Change,
  step: Step,
  log: Log,
  stopAt?: string,
): Gates & { problem: string | null } {
  const changed = changedFiles(project.root, change);
  const passed: Gates = { packed: [], proves: [], readForSecrets: false };
  for (const gate of gatesOf(project, step)) {
    const found = gate.run(project, change, changed, log, stopAt);
    if (found === null) continue;
    if (found.problem !== null) return { ...passed, problem: found.problem };
    if (found.line !== "") log(found.line);
    passed.packed.push(...found.packed);
    passed.proves.push(...found.proves);
    if (found.readForSecrets) passed.readForSecrets = true;
  }
  return { ...passed, problem: null };
}

/** `stopped` opens what is thrown at a gate that fails: it says what cannot go on. */
export function mustPassGates(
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
