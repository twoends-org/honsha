// The mark of a close that was cut short, in the plugin's folder inside git's own. What the check leaves for the close is
// in `base/checked.ts`.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stateFolder } from "../../base/project.ts";

// A close that was cut short, or whose push failed, is run again and goes on from where it stopped. The work's file
// says that it is closed, and it is the author's to write: so the close writes down the file that it left and the
// commit that it verified, and goes on only from that file, over that commit.
const CLOSED = "closed-work.mark";

const closedFile = (work: string, text: string): string =>
  `${work} ${createHash("sha256").update(text.replaceAll("\r\n", "\n")).digest("hex")}`;

/** `honsha work close` is about to leave this work's file with this text, having verified this commit. */
export function recordClose(root: string, work: string, text: string, verified: string): void {
  mkdirSync(stateFolder(root), { recursive: true });
  writeFileSync(join(stateFolder(root), CLOSED), `${closedFile(work, text)} ${verified}\n`);
}

/**
 * The commit that `honsha work close` verified when it left this work's file with this text in this folder, or null
 * where the file is not the one that it left.
 */
export function closedByCommand(root: string, work: string, text: string): string | null {
  const file = join(stateFolder(root), CLOSED);
  if (!existsSync(file)) return null;
  const mark = readFileSync(file, "utf8").trim();
  const verified = mark.slice(mark.lastIndexOf(" ") + 1);
  return mark === `${closedFile(work, text)} ${verified}` && /^[0-9a-f]{40,}$/.test(verified) ? verified : null;
}

/** The work is open again: what the close left is no longer what closes it. */
export function forgetClose(root: string): void {
  rmSync(join(stateFolder(root), CLOSED), { force: true });
}
