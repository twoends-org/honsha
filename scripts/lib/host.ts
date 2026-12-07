// What `honsha doctor` says of a repository's host: whether GitHub protects the default branch, whether a workflow
// there runs the project's checks, and whether the host warns of vulnerable dependencies. The guards of the plugin
// stop a mistake on this machine; the host is the one place that a session cannot get around, and the one that
// watches while no session runs, so the person should know whether it holds. Everything here works on what was read:
// the command does the reading.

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

/** What `gh` said of the host's alerts on vulnerable dependencies, or why nothing is known. */
export type Alerts = "on" | "off" | { unknown: string };

/**
 * The answer of `gh api repos/{owner}/{repo}/vulnerability-alerts`: GitHub answers with no content where the alerts
 * are on, and with "not found" where they are off, as it does to a user who may not read the repository's settings.
 */
export function alertsOf(result: { status: number | null; stdout: string; stderr: string }): Alerts {
  if (result.status === 0) return "on";
  const why = (result.stderr.trim() || result.stdout.trim()).split(/\r?\n/)[0] ?? "";
  if (/\bHTTP 404\b/.test(why)) return "off";
  return { unknown: why === "" ? "it gave no answer" : why };
}

/** A vulnerability that is found in what the project holds already comes with time, and no work brings it in. */
const BETWEEN =
  "between two assessments nothing else tells of a vulnerability that is found in a dependency the project holds already";

/** Of a host that is not GitHub the plugin can ask nothing: the line says what the person sees to by hand. */
export const ALERTS_ELSEWHERE = `unknown  whether the repository's host warns of vulnerable dependencies: the plugin can ask GitHub alone, and ${BETWEEN}. The person sees that the host, or a job that it runs by the clock, does`;

/** Whether GitHub warns of a vulnerability that is found in a dependency after the project took it. */
export function alertsLine(alerts: Alerts): string {
  if (alerts === "on") return "ok       GitHub warns of vulnerable dependencies (Dependabot alerts)";
  if (alerts === "off") {
    return `missing  GitHub's alerts on vulnerable dependencies: gh found none for this repository, or its user may not read the repository's settings, and ${BETWEEN}. The person turns Dependabot alerts on in the repository's settings`;
  }
  return `unknown  whether GitHub warns of vulnerable dependencies: gh could not read it (${alerts.unknown})`;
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
