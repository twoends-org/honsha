// `honsha verify`: runs the commands that the profile gives to check the project.

import { projectAt } from "../lib/project.ts";
import { runVerify } from "../lib/verify.ts";

export function verify(folder: string, log: (line: string) => void): void {
  const { root, profile } = projectAt(folder);
  if (!runVerify(root, profile.verify, log).passed) throw new Error("the project's checks fail");
}
