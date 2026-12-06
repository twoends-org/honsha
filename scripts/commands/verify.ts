// `honsha verify`: runs the commands that the profile gives to check the project.

import { findProjectRoot, PROFILE_FILE } from "../lib/paths.ts";
import { readProfile } from "../lib/profile.ts";
import { runVerify } from "../lib/verify.ts";

export function verify(folder: string, log: (line: string) => void): void {
  const root = findProjectRoot(folder);
  if (root === null) throw new Error(`no ${PROFILE_FILE} at or above ${folder}: run \`honsha init\` first`);
  if (!runVerify(root, readProfile(root).verify, log).passed) throw new Error("the project's checks fail");
}
