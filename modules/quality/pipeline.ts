// Whether the pipelines of the repository run the project's checks, as `honsha doctor` says it.

import { PROFILE_FILE } from "../../base/paths.ts";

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
        `unknown  whether ${name} runs the project's checks: git tracks it, and the working folder does not hold it`,
    ),
    ...linked.map(
      (name) =>
        `unknown  whether ${name} runs the project's checks: it is a symbolic link, or lies behind one, and a file of the repository is read through none`,
    ),
  ];
  if (pipelines.some(takesFromProfile))
    return [
      `ok       a pipeline of the repository runs the commands of \`verify\`, which it reads from \`${PROFILE_FILE}\``,
      ...unknown,
    ];
  const run = verify.filter((command) => pipelines.some(({ text }) => text.includes(command)));
  if (run.length > 0)
    return [
      `ok       a pipeline of the repository runs ${run.map((command) => `\`${command}\``).join(", ")}`,
      ...unknown,
    ];
  if (unknown.length > 0) return unknown;
  if (pipelines.length > 0) {
    return [
      `unknown  whether a pipeline of the repository runs the project's checks: none names ${verify.map((command) => `\`${command}\``).join(" or ")} as the profile writes them, and one may run them under another form`,
    ];
  }
  return [
    "missing  a pipeline on the host that runs the project's checks: the repository holds none that the plugin knows, so they run on this machine alone",
  ];
}
