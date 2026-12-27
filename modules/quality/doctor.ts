// What `honsha doctor` says of a project's checks: which are set, what they hold a change to, and whether a pipeline
// on the host runs them too.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { kindIn } from "../../base/files.ts";
import { mustGitNames } from "../../base/git.ts";
import { isPipeline } from "../../base/host.ts";
import type { Project } from "../../base/project.ts";
import { shownName } from "../../base/text.ts";
import { pipelineLine } from "./pipeline.ts";
import { type QualitySettings, settingsOf } from "./settings.ts";
import { type Line, onPoint, point } from "../../base/report.ts";

/**
 * Whether the lines that a change adds are held to a coverage in this project, and by which key of the profile they
 * are where they are not: a project that joined before the measure was there has no other way to learn of it.
 */
function coverageLine({ coverageReport, coverageMinimum }: QualitySettings): Line {
  const title = "the coverage of the lines that a change adds";
  return coverageReport === ""
    ? point(
        "coverageReport",
        title,
        "`coverageReport` in the profile names no report. Have a command of `verify` write one in LCOV, a file that git ignores, and name it there",
      )
    : onPoint(
        "coverageReport",
        title,
        `ok       the tests must run ${coverageMinimum}% of the lines that a change adds, by ${coverageReport}`,
      );
}

/**
 * A pipeline that git tracks may be missing from the working folder: removed and the removal not committed, or left
 * out by a sparse checkout. It is named, not read: whether it runs the checks is not known. So is one that is a
 * symbolic link, or lies behind one: a link that a repository holds may lead out of it, and none is followed.
 */
function pipelineLines(root: string, verify: string[]): string[] {
  const tracked = mustGitNames(root, "ls-files")
    .filter(isPipeline)
    .map((file) => ({ file, kind: kindIn(root, file) }));
  const read = tracked.filter(({ kind }) => kind === "file").map(({ file }) => readFileSync(join(root, file), "utf8"));
  const unread = tracked.filter(({ kind }) => kind !== "file" && kind !== "link").map(({ file }) => shownName(file));
  const linked = tracked.filter(({ kind }) => kind === "link").map(({ file }) => shownName(file));
  return pipelineLine(verify, read, unread, linked);
}

export function qualityLines(project: Project): Line[] {
  const settings = settingsOf(project);
  return [
    ...(settings.verify.length === 0
      ? ["missing  the commands that check the project: `verify` in the profile is empty"]
      : []),
    coverageLine(settings),
    ...(project.profile.provider === "none"
      ? []
      : pipelineLines(project.root, settings.verify).map((line) =>
          onPoint("pipeline", "a pipeline on the host that runs the checks", line),
        )),
  ];
}
