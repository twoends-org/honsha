// Who reads a change: the reviewers that the modules give, and what of this change calls for each.

import type { Asked, Reviewer } from "../../base/module.ts";
import type { Project } from "../../base/project.ts";
import { allModules, modulesOn } from "../../base/registry.ts";

export const reviewersOn = ({ profile }: Project): Reviewer[] =>
  modulesOn(profile).flatMap(({ reviewers }) => reviewers ?? []);

/** The reviewers whose words are kept off a repository that anyone may read, whether their module is on or off. */
export const confidential = (): string[] =>
  allModules()
    .flatMap(({ reviewers }) => reviewers ?? [])
    .filter((reviewer) => reviewer.confidential)
    .map(({ agent }) => agent);

interface Wanted {
  agent: string;
  /** Why it reads this change, where it does not read every one. */
  reasons: string[];
  what: string;
}

/** The reviewers that a change calls for, by what its author cannot word away: its files, and how it is worked on. */
export function wantedFor(project: Project, asked: Asked, changed: string[]): Wanted[] {
  return reviewersOn(project).flatMap(({ agent, always, reasons, what }) => {
    if (always) return [{ agent, reasons: [], what }];
    const why = [...reasons(project, changed), ...(asked.readByAll === null ? [] : [asked.readByAll])];
    return why.length === 0 ? [] : [{ agent, reasons: why, what }];
  });
}
