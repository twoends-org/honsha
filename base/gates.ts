// The gates that a change passes before its review and before its end, whichever modules give them. One function runs
// them for both steps, so that the two pass a change through the same gates, in the same order, and stop it in the
// same words. The end passes a change again after its review: what a database of vulnerabilities knows changes with no
// commit.

import { changedFiles } from "./change.ts";
import type { Change, Gate } from "./module.ts";
import type { Log, Project } from "./project.ts";
import { modulesOn } from "./registry.ts";

const gatesOf = ({ profile }: Project): Gate[] =>
  modulesOn(profile)
    .flatMap((module) => module.gates ?? [])
    .toSorted((one, other) => one.order - other.order);

/** What the gates that a change passed say of it. */
export interface Gates {
  /** For the reviewers, one line each. */
  packed: string[];
  /** For the record of what was verified, one item each. */
  proves: string[];
}

/**
 * Passes a change through the gates. The first that fails stops the step, with what it found, after `stopped`, which
 * says what cannot go on; each that passes says so in a line. `gates` are others in the tests.
 */
export function passGates(
  project: Project,
  change: Change,
  stopped: string,
  log: Log,
  gates: Gate[] = gatesOf(project),
): Gates {
  const changed = changedFiles(project.root, change);
  const passed: Gates = { packed: [], proves: [] };
  for (const gate of gates) {
    const found = gate.run(project, change, changed, log);
    if (found === null) continue;
    if (found.problem !== null) throw new Error(`${stopped}: ${found.problem}`);
    if (found.line !== "") log(found.line);
    passed.packed.push(...found.packed);
    passed.proves.push(...found.proves);
  }
  return passed;
}
