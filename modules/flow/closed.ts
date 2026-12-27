// The mark that a close leaves in the plugin's folder inside git's own, so that one that was cut short, or whose push
// failed, goes on from where it stopped.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stateFolder } from "../../base/project.ts";

// The author can write in the work's file that it is closed, so that proves nothing: a close goes on only from the very
// file that it left, over the commit that it verified.
const CLOSED = "closed-work.mark";

const closedFile = (work: string, text: string): string =>
  `${work} ${createHash("sha256").update(text.replaceAll("\r\n", "\n")).digest("hex")}`;

export function recordClose(root: string, work: string, text: string, verified: string): void {
  mkdirSync(stateFolder(root), { recursive: true });
  writeFileSync(join(stateFolder(root), CLOSED), `${closedFile(work, text)} ${verified}\n`);
}

/** The commit that the close verified, or null where the file is not as the close left it. */
export function closedByCommand(root: string, work: string, text: string): string | null {
  const file = join(stateFolder(root), CLOSED);
  if (!existsSync(file)) return null;
  const mark = readFileSync(file, "utf8").trim();
  const verified = mark.slice(mark.lastIndexOf(" ") + 1);
  return mark === `${closedFile(work, text)} ${verified}` && /^[0-9a-f]{40,}$/.test(verified) ? verified : null;
}

export function forgetClose(root: string): void {
  rmSync(join(stateFolder(root), CLOSED), { force: true });
}
