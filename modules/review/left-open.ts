// What a change left open by the record of its review, read back from the file that keeps it.

import { join } from "node:path";
import { isFile } from "../../base/files.ts";
import type { LeftOpen } from "../../base/module.ts";
import { type Project, sharedStateFolder } from "../../base/project.ts";
import { itemsOf, slashes } from "../../base/text.ts";
import { LEFT_HEAD, NOTHING_LEFT } from "./report.ts";

/**
 * The lines that the record of a review puts before what a reviewer left open, or in its place. No part of
 * these patterns can take what the next one begins with, so that a long line is read once.
 */
const OPEN_HEAD = /^\*\*([^*]+)\*\*, ([^:*]+):$/;

const HELD = /^\*\*[^*]+\*\*: what it left open is not written here/;

/** Its other lines, and the one of a change that no one reviews: they say how the rounds went, and nothing that is open. */
const isSaid = (line: string): boolean =>
  /^(?:- Round \d+, on |None[.:])/.test(line) || line === NOTHING_LEFT || line === LEFT_HEAD;

/**
 * What the last round of a change left open, by the lines that `reviewRecord` gave, as a file kept them. What a hand
 * wrote among them in another form is a finding of no reviewer by name.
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
    else if (!isSaid(line)) unnamed.push(line);
  }
  return {
    findings: parts.flatMap(({ from, lines }) => itemsOf(lines).map((item) => `${from}: ${item}`)),
    held: isHeld ? keptReports(root, record) : null,
  };
}

/** The reports that the record names as kept on the machine that ended the change, where they are here. */
function keptReports(root: string, record: string[]): string[] {
  const shared = sharedStateFolder(root);
  return [...record.join("\n").matchAll(/`(review\/[\w.-]+\/[a-z-]+-report\.md)`/g)]
    .map(([, path = ""]) => join(shared, path))
    .filter(isFile)
    .map((path) => slashes(path));
}
