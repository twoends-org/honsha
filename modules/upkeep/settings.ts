// What a project's profile says of the review of its upkeep.

import { daysKey, settingsIn } from "../../base/profile.ts";
import type { Project } from "../../base/project.ts";

export const KEYS = {
  /** After how many days the review is due again. */
  upkeepReviewDays: daysKey(30),
};

export const settingsOf = ({ profile }: Pick<Project, "profile">) => settingsIn(profile, KEYS);
