// Whether the pipelines of the repository run the project's checks, as `honsha doctor` says it.

/**
 * Whether a pipeline of the repository, on whatever host, names one of the project's checks. It reads the pipelines
 * as text, so one that runs a check under another form is not seen: where pipelines are there and none names a check,
 * whether they run one is said not to be known, with what was looked for; a pipeline is missing only where the
 * repository holds none. `unread` names the pipelines that git tracks and the working folder does not hold, and
 * `linked` those that are a symbolic link there, or lie behind one, as a reader is shown them: each is said not to be
 * known, and where none that was read runs a check, no pipeline is said to be missing, since one not read may run it.
 */
export function pipelineLine(verify: string[], pipelines: string[], unread: string[], linked: string[] = []): string[] {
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
  const run = verify.filter((command) => pipelines.some((text) => text.includes(command)));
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
