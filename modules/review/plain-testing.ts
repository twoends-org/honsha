// A project that keeps no works, for the tests of its review and of its publication.

import { mustGit } from "../../base/git.ts";
import { joinedProject, temporaryFolder } from "../../base/testing.ts";

/** A project that keeps no works and has no guards, whose origin holds what it holds: the way of the plugin itself. */
export function plainProject(profile: object = {}): { repository: string; origin: string } {
  const verify = ['node -e "process.exit(0)"'];
  const repository = joinedProject({ verify, modulesOff: ["flow", "guards"], ...profile });
  const origin = temporaryFolder();
  mustGit(origin, "init", "--quiet", "--bare", "--initial-branch", "main");
  mustGit(repository, "remote", "add", "origin", origin);
  mustGit(repository, "push", "--quiet", "origin", "main");
  return { repository, origin };
}
