// The scans of a whole repository by tools that the plugin does not carry: gitleaks reads its history for secrets,
// OSV-Scanner its lockfiles and manifests, of any language, for dependencies with a known vulnerability. A tool that is not installed is said, never passed over in silence, and
// what a tool printed stays in git's folder: a finding is read there, and no secret reaches a committed file.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { attributesPassedOver, git, gitValue } from "../../base/git.ts";
import { isDependencyFile } from "../../base/manifests.ts";
import { spawnSync, gitStarterEnvironment } from "../../base/programs.ts";
import { slashes, shownName } from "../../base/text.ts";
import { GITLEAKS, OSV } from "./tools.ts";

type ScanState =
  | "clean"
  | "findings"
  /** The scanner found nothing in what git showed it, which was not all: `detail` says what was not read. */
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

/** The graver of the two. */
export const graver = (one: Gravity, other: Gravity): Gravity =>
  GRAVITY.indexOf(one) < GRAVITY.indexOf(other) ? one : other;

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

/** How long a scan may take, in milliseconds: OSV-Scanner asks a service, which may not answer. */
const SCAN_MS = 10 * 60 * 1000;

/** Why a scanner that is there gave no answer. */
const silence = (scanner: string, error: NodeJS.ErrnoException, most: number): string =>
  error.code === "ETIMEDOUT"
    ? `${scanner} had not ended after ${most / 1000} s, and was stopped`
    : `${scanner} did not start`;

interface SecretScan {
  /** The commits to read, as `git log` takes them (`<base>..HEAD`): a change's own. Without it, the history of every branch. */
  commits?: string;
  /** Gitleaks, and another command in the tests. */
  command?: string;
  /** What has gitleaks's git pass over the repository's attributes, and another in the tests. */
  passedOver?: typeof attributesPassedOver;
  /** How long it may take, in milliseconds. */
  most?: number;
}

const NOT_READ =
  "but git is older than 2.41: a file that the repository's attributes keep out of a diff was not read (`honsha doctor` says how to update git)";

/**
 * What `git log` shows of a merge of two branches: what it holds beside what git joins by itself. Left to itself it shows
 * nothing, and of a merge of more branches it shows nothing either way.
 */
const MERGES = "--diff-merges=remerge";

/** What gitleaks asks `git log` for by itself, where it is given nothing. */
const HISTORY = "--full-history --all";

/**
 * How a value that is no secret is let through, by one entry of a file that the security reviewer always reads. The
 * scanner's own Fingerprint is not asked for: the one of a commit is no more once the change goes out as another commit,
 * and the one of what is staged silences the line for whatever comes to stand there. The entry names no rule, since what
 * one lets through another takes for its own. `pre-commit` says the same words.
 */
export const LET_THROUGH =
  'an entry [[allowlists]] of .gitleaks.toml, under [extend] with useDefault = true, that names the file in paths, with (b/)? before it where the finding writes b/ there, and the value in regexes, both whole, from ^ to $, with condition = "AND"';

/**
 * What to say of a merge of more than two branches among these commits, or among all: git shows nothing of what one adds.
 * A stash that holds untracked files is made as such a merge, and is no part of the history.
 */
function manyMerged(root: string, commits: string | undefined): string[] {
  const among = commits === undefined ? ["--exclude=refs/stash", "--all"] : [commits];
  const merge = git(root, "rev-list", "--min-parents=3", "--max-count=1", ...among);
  if (!merge) return [];
  return [
    `but git shows nothing of what ${merge.slice(0, 12)} adds, a merge of more than two branches: made again, it is one merge for each`,
  ];
}

/** Reads commits for secrets: the history of every branch, or the commits that are named. */
export function scanSecrets(
  root: string,
  folder: string,
  { commits, command = GITLEAKS.name, passedOver = attributesPassedOver, most = SCAN_MS }: SecretScan = {},
): ScanResult {
  mkdirSync(folder, { recursive: true });
  const report = join(folder, "gitleaks.json");
  rmSync(report, { force: true });
  const said = join(folder, "gitleaks.log");
  rmSync(said, { force: true });
  // A comment on the secret's own line would silence gitleaks, in a file that nobody reads for security: what is no
  // secret is let through in a file that the security reviewer always reads, as `LET_THROUGH` says.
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
    `--log-opts=${MERGES} ${commits ?? HISTORY}`,
  ];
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
    timeout: most,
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
      detail: silence(GITLEAKS.name, result.error, most),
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
  if (outcome.state === "failed") return { what: "secrets", scanner: GITLEAKS.name, ...outcome, log };
  const unread = [...(attributes === null ? [NOT_READ] : []), ...manyMerged(root, commits)];
  if (unread.length === 0) return { what: "secrets", scanner: GITLEAKS.name, ...outcome, log };
  const detail = [outcome.detail, ...unread].join(", ");
  return outcome.state === "clean"
    ? { what: "secrets", scanner: GITLEAKS.name, state: "partial", detail, log: null }
    : { what: "secrets", scanner: GITLEAKS.name, state: outcome.state, detail, log };
}

/**
 * What git ignores, by its names: the files that it holds all the same, or those that lie there and it does not hold.
 * None where git does not start or reads no repository there: the scanner then says what it can read.
 */
function ignoredBy(root: string, which: "--cached" | "--others"): string[] {
  try {
    const listed = gitValue(root, "ls-files", "-z", which, "--ignored", "--exclude-standard", "--directory");
    return (listed ?? "").split("\0").filter((name) => name !== "");
  } catch {
    return [];
  }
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
  most = SCAN_MS,
): ScanResult {
  mkdirSync(folder, { recursive: true });
  const report = join(folder, "osv-scanner.json");
  rmSync(report, { force: true });
  const said = join(folder, "osv-scanner.log");
  rmSync(said, { force: true });
  const base = { what: "dependencies", scanner: OSV.name };
  // The scanner passes over what git ignores, though git holds it, and refuses it by its name too. Told to ignore nothing
  // it reads whatever lies there, as the packages installed: only where nothing does, as in a copy of a commit, is it told.
  const ignored = ignoredBy(root, "--cached").filter(isDependencyFile);
  const whole = ignored.length > 0 && ignoredBy(root, "--others").length === 0;
  if (ignored.length > 0 && !whole) {
    const detail = `git holds and ignores ${ignored.map(shownName).join(", ")}, and ${OSV.name} passes over what git ignores: have .gitignore leave it, or take it out of git`;
    writeFileSync(said, `${detail}\n`);
    return { ...base, state: "failed", detail, log: slashes(said) };
  }
  const result = spawnSync(
    command,
    ["scan", "source", "--recursive", "--format", "json", ...(whole ? ["--no-ignore"] : []), ...more, "."],
    {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 256 * 1024 * 1024,
      timeout: most,
      env: gitStarterEnvironment(),
    },
  );
  if (result.error && (result.error as NodeJS.ErrnoException).code === "ENOENT") {
    const detail = `${OSV.name} is not installed, so ${OSV.without} (\`honsha doctor\` says how to install it)`;
    return { ...base, state: "missing", detail, log: null };
  }
  if (result.error) {
    writeFileSync(said, `${result.error.message}\n`);
    return { ...base, state: "failed", detail: silence(OSV.name, result.error, most), log: slashes(said) };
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
