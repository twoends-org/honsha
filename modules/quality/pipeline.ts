// Whether the pipelines of the repository name the project's checks, as `honsha doctor` says it.

import { PROFILE_FILE } from "../../base/paths.ts";
import { asCode, asPath } from "../../base/text.ts";

export interface Pipeline {
  file: string;
  text: string;
}

/**
 * A comment may say of a pipeline what it does not do, so of each line only what stands before one counts. YAML, and the
 * shell in it, open one with `#` alone; a Jenkinsfile has other forms, and of one it stays not known.
 */
function takesFromProfile({ file, text }: Pipeline): boolean {
  return (
    /\.ya?ml$/.test(file) &&
    text
      .split("\n")
      .map((line) => line.replace(/(?:^|\s)#.*/, ""))
      .some((code) => code.includes(PROFILE_FILE) && /\.verify\b/.test(code))
  );
}

/** A step may be turned off, and stand in the text all the same. */
const BY_TEXT = "by its text alone: what it runs is seen on the host";

/**
 * The pipelines are read as text, so one that runs a check under another form is not seen, but for YAML that takes the
 * commands from the profile: one is said to be missing only where the repository holds none. `unread` names those that
 * the working folder does not hold, and `linked` those behind a symbolic link: any of them may run the checks.
 */
export function pipelineLine(
  verify: string[],
  pipelines: Pipeline[],
  unread: string[],
  linked: string[] = [],
): string[] {
  if (verify.length === 0) return [];
  const unknown = [
    ...unread.map(
      (name) =>
        `unknown  whether ${asPath(name)} runs the project's checks: git tracks it, and the working folder does not hold it`,
    ),
    ...linked.map(
      (name) =>
        `unknown  whether ${asPath(name)} runs the project's checks: it is a symbolic link, or lies behind one, and a file of the repository is read through none`,
    ),
  ];
  if (pipelines.some(takesFromProfile))
    return [`ok       a pipeline of the repository names \`verify\` of \`${PROFILE_FILE}\`, ${BY_TEXT}`, ...unknown];
  const named = verify.filter((command) => pipelines.some(({ text }) => text.includes(command)));
  if (named.length > 0)
    return [`ok       a pipeline of the repository names ${named.map(asCode).join(", ")}, ${BY_TEXT}`, ...unknown];
  if (unknown.length > 0) return unknown;
  if (pipelines.length > 0) {
    return [
      `unknown  whether a pipeline of the repository runs the project's checks: none names ${verify.map(asCode).join(" or ")} as the profile writes them, and one may run them under another form`,
    ];
  }
  return [
    "missing  a pipeline on the host that runs the project's checks: the repository holds none that the plugin knows, so they run on this machine alone",
  ];
}
