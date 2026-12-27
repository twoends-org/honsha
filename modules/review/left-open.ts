// What a change left open by the record of its review, read back from the file that keeps it.

import { join } from "node:path";
import { isFile } from "../../base/files.ts";
import type { LeftOpen } from "../../base/module.ts";
import { type Project, sharedStateFolder } from "../../base/project.ts";
import { itemsOf, slashes } from "../../base/text.ts";
import { LEFT_HEAD, NOT_WRITTEN, NOTHING_LEFT } from "./report.ts";

/** No part of these patterns can take what the next one begins with, so that a long line is read once. */
const OPEN_HEAD = /^\*\*([^*]+)\*\*, ([^:*]+):$/;

const HELD = new RegExp(`^\\*\\*[^*]+\\*\\*: (?:${Object.values(NOT_WRITTEN).join("|")})`);

/** The line says how the rounds went, or that no one reviews the change. */
const holdsNothingOpen = (line: string): boolean =>
  /^(?:- Round \d+, on |None[.:])/.test(line) || line === NOTHING_LEFT || line === LEFT_HEAD;

/**
 * `record` is the lines of `reviewRecord` as a file kept them. What a hand wrote among them in another form becomes a
 * finding of no reviewer by name.
 */
export function leftOpen({ root }: Project, record: string[]): LeftOpen {
  const unnamed: string[] = [];
  const parts = [{ from: "a reviewer", lines: unnamed }];
  let isHeld = false;
  for (const line of record) {
    const [, reviewer, part] = OPEN_HEAD.exec(line) ?? [];
    if (reviewer !== undefined && part !== undefined) parts.push({ from: `${reviewer}, ${part}`, lines: [] });
    else if (line.startsWith(">")) parts.at(-1)?.lines.push(line.replace(/^> ?/, ""));
    else if (HELD.test(line)) isHeld = true;
    else if (!holdsNothingOpen(line)) unnamed.push(line);
  }
  return {
    findings: parts.flatMap(({ from, lines }) => itemsOf(lines).map((item) => `${from}: ${item}`)),
    held: isHeld ? keptReports(root, record) : null,
  };
}

/** Only those that are here: they are kept on the machine that ended the change. */
function keptReports(root: string, record: string[]): string[] {
  const shared = sharedStateFolder(root);
  return [...record.join("\n").matchAll(/`(review\/[\w.-]+\/[a-z-]+-report\.md)`/g)]
    .map(([, path = ""]) => join(shared, path))
    .filter(isFile)
    .map((path) => slashes(path));
}
