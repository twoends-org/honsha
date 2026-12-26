// What the tests of the lessons share: lessons as a session writes them, and the folders that hold them.

import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { homeFolder } from "../../base/paths.ts";
import { joinedProject, placeShared } from "../../base/testing.ts";
import { workNew } from "../flow/open.ts";
import { topicsOf } from "./lesson.ts";
import { parseTopic, type Store } from "./lessons.ts";

export const LOCKFILE =
  "Symptom: The build passes here and fails in CI.\nCause: The lockfile was not committed.\nDo: Commit the lockfile with the manifest.\n";

/** A shared topic as a person writes its file by hand. */
export const STORE_FILE =
  "# Lessons: store\n\n## 2026-12-01\n\n- Symptom: An install took a version that was published an hour before.\n- Cause: The store had no wait.\n- Do: Set the wait in the workspace's file.\n";

/** When the works of the tests are opened and closed: the morning of `TODAY`, on this machine's clock. */
export const NOW = new Date(2026, 11, 6, 9, 0);

export const HEREDOC =
  "Symptom: A script written in a heredoc lost its backslashes.\nCause: The shell reads them.\nDo: Write the file with the edit tool.\n";

/** The names of the topics that each store holds with a lesson in them, as a project reads them. */
export const lessonTopics = (root: string): Record<Store, string[]> => {
  const of = (store: Store): string[] =>
    topicsOf(root, store)
      .filter(({ text }) => parseTopic(text).length > 0)
      .map(({ topic }) => topic);
  return { project: of("project"), machine: of("machine"), shared: of("shared") };
};

export const TODAY = "2026-12-06";

export function capture(run: (log: (line: string) => void) => void): string {
  const lines: string[] = [];
  run((line) => lines.push(line));
  return lines.join("\n");
}

/** The folder of the machine's lessons, in the tests' home. */
export const machineLessons = (): string => join(homeFolder(), "lessons");

/** Has the tests' home hold no lesson of the machine's, as on a machine where none was written yet. */
export function forgetMachineLessons(): void {
  // It removes a folder of a home: never of the home of whoever runs the tests.
  assert.ok(machineLessons().startsWith(tmpdir()), `${machineLessons()} is not of the tests' home`);
  rmSync(machineLessons(), { recursive: true, force: true });
}

/** A project with an open work of the quick lane, on a machine with no lesson of its own that shares an empty folder. */
export function projectWithWork(): { repository: string; holder: string } {
  const repository = joinedProject();
  forgetMachineLessons();
  const holder = placeShared();
  workNew(repository, { slug: "add-login", lane: "quick", now: NOW }, () => {});
  return { repository, holder };
}
