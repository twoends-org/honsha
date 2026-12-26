// A project that keeps no works, for the tests of its review and of its publication.

import { publishedProject } from "../../base/testing.ts";

/** A project that keeps no works and has no guards, whose origin holds what it holds: the way of the plugin itself. */
export function plainProject(profile: object = {}): { repository: string; origin: string } {
  const verify = ['node -e "process.exit(0)"'];
  return publishedProject({ verify, modulesOff: ["flow", "guards"], ...profile });
}
