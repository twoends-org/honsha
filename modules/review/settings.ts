// What a project's profile says of the publication of its changes.

import { COMMANDS, settingsIn } from "../../base/profile.ts";
import type { Project } from "../../base/project.ts";

export const KEYS = {
  /** Run once the default branch is pushed: they bring what was published to where it is used. */
  publish: COMMANDS,
};

export const settingsOf = ({ profile }: Pick<Project, "profile">) => settingsIn(profile, KEYS);
