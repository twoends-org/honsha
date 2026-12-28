// What `honsha doctor` says of a project's checks: which are set, what they hold a change to, and whether a pipeline
// of the host names them too.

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
 * Names the profile's key where no coverage is asked for: a project that joined before the measure was there has no
 * other way to learn of it.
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
 * A pipeline that git tracks may be missing from the folder, removed and not committed or left out by a sparse
 * checkout; one behind a symbolic link is not read, since the link may lead out of the repository. Both are named, as
 * whether they run the checks is not known.
 */
function pipelineLines(root: string, verify: string[]): string[] {
  const tracked = mustGitNames(root, "ls-files")
    .filter(isPipeline)
    .map((file) => ({ file, kind: kindIn(root, file) }));
  const read = tracked
    .filter(({ kind }) => kind === "file")
    .map(({ file }) => ({ file, text: readFileSync(join(root, file), "utf8") }));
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
          onPoint("pipeline", "a pipeline on the host that names the checks", line),
        )),
  ];
}
