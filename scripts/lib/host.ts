// What `honsha doctor` says of a repository on GitHub: whether the host protects the default branch, and whether a
// workflow there runs the project's checks. The guards of the plugin stop a mistake on this machine; the host is the
// one place that a session cannot get around, so the person should know whether it holds. Everything here works on
// what was read: the command does the reading.

/** What `gh` said of the default branch, or why nothing is known. */
export type Protection = "protected" | "open" | { unknown: string };

/** The answer of `gh api repos/{owner}/{repo}/branches/<branch> --jq .protected`, as a protection. */
export function protectionOf(result: { status: number | null; stdout: string; stderr: string }): Protection {
  const said = result.stdout.trim();
  if (result.status === 0 && said === "true") return "protected";
  if (result.status === 0 && said === "false") return "open";
  const why = (result.stderr.trim() || said).split(/\r?\n/)[0] ?? "";
  return { unknown: why === "" ? "it gave no answer" : why };
}

export function protectionLine(branch: string, protection: Protection): string {
  if (protection === "protected") return `ok       GitHub protects \`${branch}\``;
  if (protection === "open") {
    return (
      `missing  the protection of \`${branch}\` on GitHub: nothing there stops a push or a merge that the guards here ` +
      "miss. The person sets a rule for the branch in the repository's settings"
    );
  }
  return `unknown  whether GitHub protects \`${branch}\`: gh could not read it (${protection.unknown})`;
}

/**
 * Whether a workflow of the repository names one of the project's checks. It reads the workflows as text, so a
 * workflow that runs a check under another name is not seen: the line says what was looked for.
 */
export function workflowLine(verify: string[], workflows: string[]): string[] {
  if (verify.length === 0) return [];
  const run = verify.filter((command) => workflows.some((text) => text.includes(command)));
  if (run.length > 0)
    return [`ok       a workflow on GitHub runs ${run.map((command) => `\`${command}\``).join(", ")}`];
  return [
    `missing  a workflow on GitHub that runs the project's checks: none under \`.github/workflows/\` names ${verify
      .map((command) => `\`${command}\``)
      .join(" or ")}, so they run on this machine alone`,
  ];
}
