// What a review of the upkeep reads of the project's works: what each closed one left over, and what its reviewers left
// open.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isFile, kindIn } from "../../base/files.ts";
import { git } from "../../base/git.ts";
import type { UpkeepLines } from "../../base/module.ts";
import { type Project, sharedStateFolder } from "../../base/project.ts";
import { itemsOf, linesOf } from "../../base/text.ts";
import { highestNumber, isClosed, parseWork, WORK_FOLDER } from "./work-file.ts";

/** The items under "Left over" in a work's file. */
export function leftOver(text: string): string[] {
  const lines = parseWork(text).sections.get("Outcome/Left over") ?? [];
  return /^(?:none|nothing)\.?$/i.test(lines.join("\n").trim()) ? [] : itemsOf(lines);
}

interface OpenFinding {
  /** Whose it is, and the part of the report that held it: `reviewer, weak points`. */
  from: string;
  text: string;
}

/**
 * The lines that the record of a review puts before what a reviewer left open, or in its place. No part of
 * these patterns can take what the next one begins with, so that a long line is read once.
 */
const OPEN_HEAD = /^\*\*([^*]+)\*\*, ([^:*]+):$/;

export const HELD = /^\*\*[^*]+\*\*: what it left open is not written here/;

/** Its other lines, and the one of the quick lane's close: they say how the rounds went, and nothing that is open. */
const NOTHING_OPEN =
  /^(?:- Round \d+, on |None[.:]|The last round left nothing open\.$|What the last round left open, in the reviewers' words:$)/;

/**
 * What the last round of a work left open, as the review wrote it in the work's file, and whether the file says that
 * a reviewer's text is not written there, as in a repository that anyone can read. What a hand wrote there in another
 * form is a finding of no reviewer by name.
 */
export function openFindings(text: string): { findings: OpenFinding[]; held: boolean } {
  const unnamed: string[] = [];
  const parts = [{ from: "a reviewer", lines: unnamed }];
  let held = false;
  for (const line of parseWork(text).sections.get("Outcome/Review") ?? []) {
    const [, reviewer, part] = OPEN_HEAD.exec(line) ?? [];
    if (reviewer !== undefined && part !== undefined) parts.push({ from: `${reviewer}, ${part}`, lines: [] });
    else if (line.startsWith(">")) parts.at(-1)?.lines.push(line.replace(/^> ?/, ""));
    else if (HELD.test(line)) held = true;
    else if (!NOTHING_OPEN.test(line)) unnamed.push(line);
  }
  return { findings: parts.flatMap(({ from, lines }) => itemsOf(lines).map((item) => ({ from, text: item }))), held };
}

interface ClosedWork {
  name: string;
  text: string;
}

/**
 * The closed works whose file is not as it was at a commit, in order, or every one where there is no such commit. A
 * work that was open then, or whose branch was not merged, is among them once it is closed. A file that a symbolic link
 * leads to is none: a link that a repository holds may lead out of it.
 */
function closedSince(root: string, since: string | null): ClosedWork[] {
  const folder = join(root, WORK_FOLDER);
  if (kindIn(root, folder) !== "folder") return [];
  return readdirSync(folder)
    .filter((file) => file.endsWith(".md") && kindIn(root, join(folder, file)) === "file")
    .toSorted()
    .map((file) => ({ name: file.slice(0, -".md".length), text: readFileSync(join(folder, file), "utf8") }))
    .filter(({ name, text }) => highestNumber([name]) > 0 && isClosed(text))
    .filter(({ name, text }) => {
      const then = since === null ? null : git(root, "show", `${since}:./${WORK_FOLDER}/${name}.md`);
      return then === null || then.trim() !== text.replaceAll("\r\n", "\n").trim();
    });
}

/** The reports that the file of a work names as kept on this machine, where they are. */
function keptReports(root: string, text: string): string[] {
  const shared = sharedStateFolder(root);
  return [...text.matchAll(/`(review\/[\w.-]+\/[a-z-]+-report\.md)`/g)]
    .map(([, path = ""]) => join(shared, path))
    .filter(isFile)
    .map((path) => path.replaceAll("\\", "/"));
}

export function upkeepOfWorks({ root }: Project, since: string | null): UpkeepLines {
  const reviewed = closedSince(root, since).map((work) => ({ ...work, ...openFindings(work.text) }));
  const left = reviewed.flatMap(({ name, text }) => leftOver(text).map((item) => `${name}: ${item}`));
  const findings = reviewed.flatMap(({ name, findings: open }) =>
    open.map(({ from, text }) => `${name}, ${from}: ${text}`),
  );
  const held = reviewed
    .filter((work) => work.held)
    .map(({ name, text }) => {
      const kept = keptReports(root, text);
      const where = kept.length === 0 ? "this clone keeps no report of it" : `read it in ${kept.join(", ")}`;
      return `${name}: a reviewer left something open that the file does not write, for the reason that it gives; ${where}`;
    });
  return {
    project: [
      ...linesOf("left", left, "nothing is left over by the closed works that were read"),
      ...linesOf("finding", findings, "no finding is left open in the closed works that were read"),
      ...linesOf("held", held, "no closed work that was read holds back what a reviewer left open"),
    ],
    machine: [],
  };
}
