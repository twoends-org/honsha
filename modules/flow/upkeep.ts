// What a review of the upkeep reads of the project's works: what each closed one left over, and what its reviewers left
// open.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { kindIn } from "../../base/files.ts";
import { git } from "../../base/git.ts";
import type { LeftOpen, UpkeepLines } from "../../base/module.ts";
import type { Project } from "../../base/project.ts";
import { modulesOn } from "../../base/registry.ts";
import { itemsOf, linesOf } from "../../base/text.ts";
import { highestNumber, isClosed, parseWork, WORK_FOLDER } from "./work-file.ts";

/** The items under "Left over" in a work's file. */
export function leftOver(text: string): string[] {
  const lines = parseWork(text).sections.get("Outcome/Left over") ?? [];
  return /^(?:none|nothing)\.?$/i.test(lines.join("\n").trim()) ? [] : itemsOf(lines);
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
      const then = since === null ? null : git(root, "show", `${since}:${WORK_FOLDER}/${name}.md`);
      return then === null || then.trim() !== text.replaceAll("\r\n", "\n").trim();
    });
}

/** What the module that reviews a change reads in what a work's file keeps of its review. */
function leftOpen(project: Project, text: string): LeftOpen[] {
  const record = parseWork(text).sections.get("Outcome/Review") ?? [];
  return modulesOn(project.profile).flatMap((module) => module.leftOpen?.(project, record) ?? []);
}

export function upkeepOfWorks(project: Project, since: string | null): UpkeepLines {
  const closed = closedSince(project.root, since);
  const left = closed.flatMap(({ name, text }) => leftOver(text).map((item) => `${name}: ${item}`));
  const open = closed.flatMap(({ name, text }) => leftOpen(project, text).map((each) => ({ name, ...each })));
  const findings = open.flatMap(({ name, findings: each }) => each.map((finding) => `${name}, ${finding}`));
  const held = open.flatMap(({ name, held: reports }) => {
    if (reports === null) return [];
    const where = reports.length === 0 ? "this clone keeps no report of it" : `read it in ${reports.join(", ")}`;
    return [
      `${name}: a reviewer left something open that the file does not write, for the reason that it gives; ${where}`,
    ];
  });
  // Where no module reads a review nothing was looked at, which is not that nothing was found.
  const isRead = modulesOn(project.profile).some((module) => module.leftOpen !== undefined);
  return {
    project: [
      ...linesOf("left", left, "nothing is left over by the closed works that were read"),
      ...(isRead
        ? [
            ...linesOf("finding", findings, "no finding is left open in the closed works that were read"),
            ...linesOf("held", held, "no closed work that was read holds back what a reviewer left open"),
          ]
        : []),
    ],
    machine: [],
  };
}
