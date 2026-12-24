// The scans of a whole repository by tools that the plugin does not carry: gitleaks reads its history for secrets,
// OSV-Scanner its lockfiles and manifests, of any language, for dependencies with a known vulnerability. A tool that is not installed is said, never passed over in silence, and
// what a tool printed stays in git's folder: a finding is read there, and no secret reaches a committed file.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { attributesPassedOver } from "../../base/git.ts";
import { spawnSync, gitStarterEnvironment } from "../../base/programs.ts";
import { GITLEAKS, OSV } from "./tools.ts";

type ScanState =
  | "clean"
  | "findings"
  /** The scanner found nothing, and git was too old to show it every file: `detail` says what was not read. */
  | "partial"
  /** The scanner ran and did not end as a scan does: nothing is known. */
  | "failed"
  /** The scanner is not installed. */
  | "missing"
  /** The repository holds nothing that the scanner reads. */
  | "nothing";

export interface ScanResult {
  /** What was looked for: `secrets` or `dependencies`. */
  what: string;
  /** The tool and, where it reads one, the file. */
  scanner: string;
  state: ScanState;
  /** The findings counted, why it failed, or what its absence leaves unread. */
  detail: string;
  /** The file with all that the scanner printed, as an absolute path with forward slashes, or null where it did not run. */
  log: string | null;
}

type Outcome = Pick<ScanResult, "state" | "detail">;

/** The exit code that gitleaks is asked to give for leaks, since by itself it gives 1 for a leak and for an error alike. */
const LEAKS = 3;

/** Reads how a gitleaks run ended: its exit code and its JSON report, a list with one entry for each leak. */
export function readGitleaks(status: number | null, report: string | null, read = "the history"): Outcome {
  if (status === 0) return { state: "clean", detail: `no secret in ${read}` };
  if (status !== LEAKS) return { state: "failed", detail: `it ended with code ${status ?? "none"}` };
  let leaks: unknown;
  try {
    leaks = JSON.parse(report ?? "");
  } catch {
    leaks = null;
  }
  if (!Array.isArray(leaks)) return { state: "findings", detail: "it found leaks, and its report cannot be read" };
  const rules = new Set(leaks.map((leak) => String((leak as { RuleID?: unknown } | null)?.RuleID ?? "unknown rule")));
  return {
    state: "findings",
    detail: `${plural(leaks.length, "finding")}, by the ${rules.size === 1 ? "rule" : "rules"} ${[...rules].toSorted().join(", ")}`,
  };
}

/** The gravity of a vulnerability by its CVSS score, the gravest first, and `unrated` where the database gives none. */
const GRAVITY = ["critical", "high", "medium", "low", "unrated"] as const;
export type Gravity = (typeof GRAVITY)[number];

export function gravityOf(score: unknown): Gravity {
  const number = typeof score === "string" && score.trim() !== "" ? Number(score) : NaN;
  if (Number.isNaN(number) || number <= 0) return "unrated";
  if (number >= 9) return "critical";
  if (number >= 7) return "high";
  return number >= 4 ? "medium" : "low";
}

/** OSV-Scanner's exit codes: 0 with nothing found, 1 with vulnerabilities, and this where it found no package to read. */
const NO_PACKAGES = 128;

/**
 * Reads how a run of `osv-scanner --format json` ended: its exit code and what it printed. A vulnerability is one
 * of its `groups`, which hold under one entry the names that the databases give to the same hole.
 */
export function readOsv(status: number | null, printed: string): Outcome {
  if (status === NO_PACKAGES) {
    return { state: "nothing", detail: "the repository holds no file of dependencies that osv-scanner reads" };
  }
  if (status !== 0 && status !== 1) return { state: "failed", detail: `it ended with code ${status ?? "none"}` };
  let data: unknown;
  try {
    data = JSON.parse(printed);
  } catch {
    return { state: "failed", detail: "what it printed is no JSON" };
  }
  const results = (data as { results?: unknown } | null)?.results;
  if (!Array.isArray(results)) return { state: "failed", detail: "it gave no results" };
  const counts = new Map<(typeof GRAVITY)[number], number>();
  for (const result of results as { packages?: unknown }[]) {
    const packages = Array.isArray(result?.packages) ? result.packages : [];
    for (const each of packages as { groups?: unknown; vulnerabilities?: unknown }[]) {
      // A report without groups counts each name of a hole: more than there are, and never fewer.
      const holes = Array.isArray(each?.groups) ? each.groups : each?.vulnerabilities;
      for (const hole of Array.isArray(holes) ? (holes as { max_severity?: unknown }[]) : []) {
        const gravity = gravityOf(hole?.max_severity);
        counts.set(gravity, (counts.get(gravity) ?? 0) + 1);
      }
    }
  }
  const total = [...counts.values()].reduce((sum, count) => sum + count, 0);
  if (total === 0) {
    return status === 0
      ? { state: "clean", detail: "no dependency with a known vulnerability" }
      : { state: "findings", detail: "it found something, and its report names no vulnerability" };
  }
  const found = GRAVITY.filter((gravity) => counts.has(gravity)).map((gravity) => `${counts.get(gravity)} ${gravity}`);
  return { state: "findings", detail: `${plural(total, "finding")} (${found.join(", ")})` };
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

/** A scan in one line, for the person and for the pack. */
export function scanLine({ what, scanner, state, detail, log }: ScanResult): string {
  const where = log === null || state === "clean" ? "" : `: \`${log}\``;
  if (state === "missing" || state === "nothing") return `${what}: ${detail}`;
  if (state === "failed")
    return `${what}, ${scanner}: it did not run to its end, so nothing is known (${detail})${where}`;
  return `${what}, ${scanner}: ${detail}${where}`;
}

/** What a session is told where a scan found no scanner: installing one is the person's. Null where each was there. */
export function missingScanner(scans: ScanResult[]): string | null {
  return scans.some(({ state }) => state === "missing")
    ? "Install no scanner yourself: `honsha doctor` says how the person does."
    : null;
}

const slashes = (path: string): string => path.replaceAll("\\", "/");

interface SecretScan {
  /** The commits to read, as `git log` takes them (`<base>..HEAD`): a change's own. Without it, the history of every branch. */
  commits?: string;
  /** Gitleaks, and another command in the tests. */
  command?: string;
  /** What has gitleaks's git pass over the repository's attributes, and another in the tests. */
  passedOver?: typeof attributesPassedOver;
}

const NOT_READ = "but git is older than 2.41: a file that the repository's attributes keep out of a diff was not read";

/** Reads commits for secrets: the history of every branch, or the commits that are named. */
export function scanSecrets(
  root: string,
  folder: string,
  { commits, command = GITLEAKS.name, passedOver = attributesPassedOver }: SecretScan = {},
): ScanResult {
  mkdirSync(folder, { recursive: true });
  const report = join(folder, "gitleaks.json");
  rmSync(report, { force: true });
  const said = join(folder, "gitleaks.log");
  rmSync(said, { force: true });
  // A comment on the secret's own line would silence gitleaks, in a file that nobody reads for security: what is no
  // secret is silenced in `.gitleaksignore` alone, which the security reviewer always reads.
  const args = [
    "git",
    "--no-banner",
    "--no-color",
    "--redact",
    "--ignore-gitleaks-allow",
    "--report-format",
    "json",
    "--report-path",
    report,
  ];
  if (commits !== undefined) args.push(`--log-opts=${commits}`);
  // Gitleaks reads the patches of a git that it starts itself: an attribute of the repository that calls a file binary
  // would leave its lines out of them, and the scan would find nothing in it.
  let attributes: string | null = null;
  try {
    attributes = passedOver(root);
  } catch {
    // Git does not start: neither does gitleaks's own, and the run below says so.
  }
  const result = spawnSync(command, [...args, "--exit-code", String(LEAKS), root], {
    cwd: root,
    encoding: "utf8",
    env: gitStarterEnvironment(attributes === null ? {} : { GIT_ATTR_SOURCE: attributes }),
  });
  // Only a command that is not there is "not installed": one that is there and does not start has failed.
  if (result.error && (result.error as NodeJS.ErrnoException).code === "ENOENT") {
    return {
      what: "secrets",
      scanner: GITLEAKS.name,
      state: "missing",
      detail: `${GITLEAKS.name} is not installed, so ${GITLEAKS.without} (\`honsha doctor\` says how to install it)`,
      log: null,
    };
  }
  if (result.error) {
    writeFileSync(said, `${result.error.message}\n`);
    return {
      what: "secrets",
      scanner: GITLEAKS.name,
      state: "failed",
      detail: `${GITLEAKS.name} did not start`,
      log: slashes(said),
    };
  }
  // A run that ends before its scan writes no report: what it printed says why.
  let written: string | null;
  try {
    written = readFileSync(report, "utf8");
  } catch {
    written = null;
    writeFileSync(said, `${result.stdout}${result.stderr}`);
  }
  const log = slashes(written === null ? said : report);
  const read = commits === undefined ? "the history" : "the change's commits";
  const outcome = readGitleaks(result.status, written, read);
  if (outcome.state === "clean" && attributes === null)
    return {
      what: "secrets",
      scanner: GITLEAKS.name,
      state: "partial",
      detail: `${outcome.detail}, ${NOT_READ}`,
      log: null,
    };
  return { what: "secrets", scanner: GITLEAKS.name, ...outcome, log };
}

/**
 * Has OSV-Scanner read the dependencies of the whole repository: every lockfile and manifest that it knows, in any
 * folder that git does not ignore. The command is another in the tests; `more` holds options of the scanner's own.
 */
export function scanDependencies(
  root: string,
  folder: string,
  command = OSV.name,
  more: readonly string[] = [],
): ScanResult {
  mkdirSync(folder, { recursive: true });
  const report = join(folder, "osv-scanner.json");
  rmSync(report, { force: true });
  const said = join(folder, "osv-scanner.log");
  rmSync(said, { force: true });
  const base = { what: "dependencies", scanner: OSV.name };
  const result = spawnSync(command, ["scan", "source", "--recursive", "--format", "json", ...more, "."], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    env: gitStarterEnvironment(),
  });
  if (result.error && (result.error as NodeJS.ErrnoException).code === "ENOENT") {
    const detail = `${OSV.name} is not installed, so ${OSV.without} (\`honsha doctor\` says how to install it)`;
    return { ...base, state: "missing", detail, log: null };
  }
  if (result.error) {
    writeFileSync(said, `${result.error.message}\n`);
    return { ...base, state: "failed", detail: `${OSV.name} did not start`, log: slashes(said) };
  }
  const outcome = readOsv(result.status, result.stdout);
  if (outcome.state === "nothing") return { ...base, ...outcome, log: null };
  // A run that failed printed why beside its report, and not in it.
  if (outcome.state === "failed") {
    writeFileSync(said, `${result.stdout}\n--- stderr ---\n${result.stderr}`);
    return { ...base, ...outcome, log: slashes(said) };
  }
  writeFileSync(report, result.stdout);
  return { ...base, ...outcome, log: slashes(report) };
}

/** The same scan, whose report names every package that it read, and not only those with a known vulnerability. */
export function scanPackages(root: string, folder: string, command = OSV.name): ScanResult {
  return scanDependencies(root, folder, command, ["--all-packages"]);
}

/** Runs every scan over the repository, and keeps what the scanners printed in `folder`. */
export function runScans(root: string, folder: string): ScanResult[] {
  mkdirSync(folder, { recursive: true });
  return [scanSecrets(root, folder), scanDependencies(root, folder)];
}
