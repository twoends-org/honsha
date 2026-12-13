// What `honsha doctor` says of a repository's host: whether it protects the default branch, whether a pipeline there
// runs the project's checks, and whether the host warns of vulnerable dependencies. GitHub is the one host that the
// plugin can ask; of another it says what it cannot know, and reads the pipelines that the repository holds. The guards of the plugin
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

/** What a program that the doctor runs answered. */
interface Answer {
  status: number | null;
  stdout: string;
  stderr: string;
}

/**
 * What `gh` said of the host's alerts on vulnerable dependencies: on, off, hidden from a user who does not administer
 * the repository, or why nothing is known.
 */
export type Alerts = "on" | "off" | "hidden" | { unknown: string };

/** The first line of what a program said, its errors first. */
const firstLine = (result: Answer): string => (result.stderr.trim() || result.stdout.trim()).split(/\r?\n/)[0] ?? "";

/**
 * The answer of `gh api repos/{owner}/{repo}/vulnerability-alerts`: GitHub answers with no content where the alerts
 * are on, and with "not found" where they are off, as it does to a user who does not administer the repository: only
 * an administrator reads that setting. Who gh's user is decides what "not found" says: `alertsWhereNotFound`.
 */
export function alertsOf(result: Answer): Exclude<Alerts, "off" | "hidden"> | "not found" {
  if (result.status === 0) return "on";
  const why = firstLine(result);
  if (/\bHTTP 404\b/.test(why)) return "not found";
  return { unknown: why === "" ? "it gave no answer" : why };
}

/**
 * Where GitHub answered "not found" for the alerts, what that says, by the answer of
 * `gh api repos/{owner}/{repo} --jq .permissions.admin`: they are off where gh's user administers the repository, and
 * hidden from it where it does not.
 */
export function alertsWhereNotFound(rights: Answer): Alerts {
  const said = rights.stdout.trim();
  if (rights.status === 0 && said === "true") return "off";
  if (rights.status === 0 && said === "false") return "hidden";
  const why = firstLine(rights);
  return {
    unknown: `GitHub answered "not found", and gh could not read whether its user administers the repository: ${why === "" ? "it gave no answer" : why}`,
  };
}

/** A vulnerability that is found in what the project holds already comes with time, and no work brings it in. */
const BETWEEN =
  "between two assessments nothing else tells of a vulnerability that is found in a dependency the project holds already";

/** Of a host that is not GitHub the plugin can ask nothing: the lines say what the person sees to by hand. */
export function elsewhereLines(branch: string): string[] {
  return [
    `unknown  whether the repository's host protects \`${branch}\`: the plugin can ask GitHub alone, and nothing but the host stops a push or a merge that the guards here miss. The person sees that the host has a rule for the branch`,
    `unknown  whether the repository's host warns of vulnerable dependencies: the plugin can ask GitHub alone, and ${BETWEEN}. The person sees that the host, or a job that it runs by the clock, does`,
  ];
}

/** The folders where the hosts, and the services that run pipelines for them, look for their own files. */
export const HOST_FOLDER =
  /^\.(github|gitlab|gitea|forgejo|circleci|buildkite|teamcity|woodpecker|azure-pipelines|azuredevops)\//;

/** The pipelines that are one file, by name and in any folder. */
export const PIPELINE_FILE =
  /(^|\/)(\.gitlab-ci\.yml|Jenkinsfile(?!\.md$)[^/]*|azure-pipelines[^/]*\.ya?ml|bitbucket-pipelines\.yml|\.travis\.yml|\.drone\.yml|\.woodpecker\.ya?ml|appveyor\.yml|cloudbuild\.ya?ml|buildspec\.ya?ml)$/;

/** Whether a file is a pipeline of some host: the one list for the review, which reads a change to one for security. */
export function isPipeline(path: string): boolean {
  return PIPELINE_FILE.test(path) || (HOST_FOLDER.test(path) && /\.ya?ml$/.test(path));
}

/** Whether a remote's address is of GitHub: github.com, a GitHub Enterprise server whose name says so, or `ghe.com`. */
export function isGitHub(address: string): boolean {
  const host = /^(?:[a-z+]+:\/\/)?(?:[^@/]+@)?([^:/]+)/i.exec(address.trim())?.[1]?.toLowerCase() ?? "";
  return /(^|\.)github\./.test(host) || /(^|\.)ghe\.com$/.test(host);
}

/** Whether GitHub warns of a vulnerability that is found in a dependency after the project took it. */
export function alertsLine(alerts: Alerts): string {
  if (alerts === "on") return "ok       GitHub warns of vulnerable dependencies (Dependabot alerts)";
  if (alerts === "off") {
    return `missing  GitHub's alerts on vulnerable dependencies: they are off for this repository, and ${BETWEEN}. The person turns Dependabot alerts on in the repository's settings`;
  }
  if (alerts === "hidden") {
    return "unknown  whether GitHub warns of vulnerable dependencies: GitHub answers \"not found\" to a user who does not administer the repository, and gh's user does not: only an administrator reads that setting. The person looks for Dependabot alerts in the repository's settings";
  }
  return `unknown  whether GitHub warns of vulnerable dependencies: gh could not read it (${alerts.unknown})`;
}

/**
 * Whether a pipeline of the repository, on whatever host, names one of the project's checks. It reads the pipelines
 * as text, so one that runs a check under another name is not seen: the line says what was looked for. `unread` names
 * the pipelines that git tracks and the working folder does not hold, as a reader is shown them: each is said not to be
 * known, and where none that was read runs a check, no pipeline is said to be missing, since one not read may run it.
 */
export function pipelineLine(verify: string[], pipelines: string[], unread: string[]): string[] {
  if (verify.length === 0) return [];
  const unknown = unread.map(
    (name) =>
      `unknown  whether ${name} runs the project's checks: git tracks it, and the working folder does not hold it`,
  );
  const run = verify.filter((command) => pipelines.some((text) => text.includes(command)));
  if (run.length > 0)
    return [
      `ok       a pipeline of the repository runs ${run.map((command) => `\`${command}\``).join(", ")}`,
      ...unknown,
    ];
  if (unknown.length > 0) return unknown;
  const found =
    pipelines.length === 0
      ? "the repository holds none that the plugin knows"
      : `none of the repository's names ${verify.map((command) => `\`${command}\``).join(" or ")}`;
  return [
    `missing  a pipeline on the host that runs the project's checks: ${found}, so they run on this machine alone`,
  ];
}
