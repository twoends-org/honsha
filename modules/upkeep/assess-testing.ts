// What the tests of the assessments share: projects to assess, and the answers of the assessors.

import { join } from "node:path";
import { mustGit } from "../../base/git.ts";
import { projectAt, stateFolder } from "../../base/project.ts";
import { commitFile, joinedProject } from "../../base/testing.ts";
import { assess, assessKeep, assessRecord } from "./assess.ts";

export const SECURITY = join("docs", "security", "assessment.md");

export const QUALITY = join("docs", "quality", "assessment.md");

export const WORK = "0001-assessment";

/** The morning of `TODAY`, on this machine's clock. */
export const NOW = new Date(2026, 11, 6, 9, 0);

export const TODAY = "2026-12-06";

export function capture(run: (log: (line: string) => void) => void): string {
  const lines: string[] = [];
  run((line) => lines.push(line));
  return lines.join("\n");
}

/** Throws what the agent would be told where its answer is not kept. */
export function record(repository: string, kind: string, answer: string, log: (line: string) => void): void {
  const told = assessKeep(projectAt(repository), `${kind}-assessor`, answer);
  if (told !== null) throw new Error(told);
  assessRecord(repository, TODAY, log);
}

export function securityAnswer(commit: string): string {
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

export function qualityAnswer(commit: string, seen = "none"): string {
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

/** The project holds a file that its path marks as sensitive. */
export function assessed(kinds: string[] = [], more: object = {}): { repository: string; head: string; shown: string } {
  const repository = joinedProject({ verify: ['node -e "process.exit(0)"'], public: false, ...more });
  commitFile(repository, "auth.js", "export const ok = true;\n");
  const head = mustGit(repository, "rev-parse", "HEAD");
  const shown = capture((log) => assess(repository, kinds, NOW, log));
  return { repository, head, shown };
}

export const folderOf = (repository: string, work = WORK): string => join(stateFolder(repository), "assessment", work);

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
