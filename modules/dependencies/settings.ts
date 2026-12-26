// What a project's profile says of its dependencies.

import { COMMANDS, settingsIn } from "../../base/profile.ts";
import type { Project } from "../../base/project.ts";

export const KEYS = {
  /** The commands that list what can be updated, and change nothing. */
  outdated: COMMANDS,
};

export const settingsOf = ({ profile }: Pick<Project, "profile">) => settingsIn(profile, KEYS);
