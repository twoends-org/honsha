// `honsha levels`: which model and which effort each activity of this project is at, by its profile and, for what the
// profile leaves unsaid, by the plugin's defaults. The plugin itself puts its reviewers and assessors on `review`
// alone: the others are said for whoever starts a session.

import { PROFILE_FILE } from "../../base/paths.ts";
import { ACTIVITIES, type Activity, type Profile, type Setting } from "../../base/profile.ts";
import { type Log, projectAt } from "../../base/project.ts";
import { slashes } from "../../base/text.ts";

/** What an activity is at, in a few words. The plugin names no model: one that is unsaid is the starting session's. */
function settingLine({ model, effort }: Setting): string {
  return `model: ${model === undefined ? "that of the session that starts it" : `\`${model}\``}, effort: \`${effort}\``;
}

/** Each activity of the project with what it is at, in words. */
export function activityLines({ activities }: Profile): { activity: Activity; line: string }[] {
  return ACTIVITIES.map((activity) => ({ activity, line: settingLine(activities[activity]) }));
}

export function levels(folder: string, log: Log): void {
  const { root, profile } = projectAt(folder);
  log(`The model and the effort of each activity in this project, ${slashes(root)}:`);
  // Another program finds an activity by the first word of its line, as "What other programs read" in
  // docs/project/architecture.md says: a test holds the form.
  for (const { activity, line } of activityLines(profile)) log(`${activity.padEnd(8)} ${line}`);
  log("");
  log(
    "`plan` is the session of a work until its plan is approved, `code` the same session from there on and the whole of a quick work, `review` the plugin's reviewers and assessors.",
  );
  log(
    `\`activities\` in ${PROFILE_FILE} gives one another model or effort, on the person's word; what it leaves unsaid is the plugin's default.`,
  );
}
