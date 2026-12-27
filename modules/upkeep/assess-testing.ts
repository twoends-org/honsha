// What the tests of the assessments share: projects to assess, and the answers of the assessors.

import { join } from "node:path";
import { mustGit } from "../../base/git.ts";
import { projectAt, stateFolder } from "../../base/project.ts";
import { commitFile, joinedProject } from "../../base/testing.ts";
import { assess, assessKeep, assessRecord } from "./assess.ts";

export const SECURITY = join("docs", "security", "assessment.md");

export const QUALITY = join("docs", "quality", "assessment.md");

export const WORK = "0001-assessment";

/** When the works of the tests are opened and closed: the morning of `TODAY`, on this machine's clock. */
export const NOW = new Date(2026, 11, 6, 9, 0);

export const TODAY = "2026-12-06";

export function capture(run: (log: (line: string) => void) => void): string {
  const lines: string[] = [];
  run((line) => lines.push(line));
  return lines.join("\n");
}

/** Keeps an assessor's answer as the end of its agent does, and records it: it throws what the agent would be told. */
export function record(repository: string, kind: string, answer: string, log: (line: string) => void): void {
  const told = assessKeep(projectAt(repository), `${kind}-assessor`, answer);
  if (told !== null) throw new Error(told);
  assessRecord(repository, TODAY, log);
}

/** An answer of the security assessor, with one finding. */
export function security(commit: string): string {
  return [
    `assessment ${commit}`,
    "",
    "## Summary",
    "",
    "A small project.",
    "",
    "## Findings",
    "",
    "1. [medium] auth.js:1 — a caller reads another's record. To close it: check the owner.",
    "",
    "## Weak points",
    "",
    "none",
    "",
    "## False alarms",
    "",
    "none",
    "",
    "## Not read",
    "",
    "none",
    "",
  ].join("\n");
}

/** An answer of the quality assessor, with no finding, and what it happened to see of the security. */
export function quality(commit: string, seen = "none"): string {
  return [
    `assessment ${commit}`,
    "",
    "## Summary",
    "",
    "Sound.",
    "",
    "## Findings",
    "",
    "none",
    "",
    "## Security",
    "",
    seen,
    "",
    "## Not read",
    "",
    "none",
    "",
  ].join("\n");
}

/** A project with a file that its path marks as sensitive, and an assessment of these kinds begun. */
export function assessed(kinds: string[] = [], more: object = {}): { repository: string; head: string; shown: string } {
  const repository = joinedProject({ verify: ['node -e "process.exit(0)"'], ...more });
  commitFile(repository, "auth.js", "export const ok = true;\n");
  const head = mustGit(repository, "rev-parse", "HEAD");
  const shown = capture((log) => assess(repository, kinds, NOW, log));
  return { repository, head, shown };
}

export const folderOf = (repository: string, work = WORK): string => join(stateFolder(repository), "assessment", work);

/** An assessment begun in a project of this profile, where the host says this of who reads it: what it printed, and how often the host was asked. */
export function begun(
  profile: object,
  kinds: string[],
  readers: "anyone" | "some" | { unknown: string },
): { shown: string; asked: number } {
  const repository = joinedProject({ verify: ['node -e "process.exit(0)"'], ...profile });
  let asked = 0;
  const shown = capture((log) =>
    assess(repository, kinds, NOW, log, () => {
      asked += 1;
      return readers;
    }),
  );
  return { shown, asked };
}
