// The scans of a whole repository by tools that the plugin does not carry: gitleaks reads its history for secrets,
// OSV-Scanner its lockfiles and manifests, of any language, for dependencies with a known vulnerability. A tool that is not installed is said, never passed over in silence, and
// what a tool printed stays in git's folder: a finding is read there, and no secret reaches a committed file.

import { spawnSync } from "./programs.ts";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export interface Tool {
  name: string;
  /** The command that prints its version. */
  version: string;
  /** What the plugin uses it for, as the end of "without it …". */
  without: string;
  /** How to install it, by platform; elsewhere the page says. */
  install: Partial<Record<NodeJS.Platform, string>>;
  /**
   * On Linux, the command for each package manager that the tool's own page names, the distribution's before
   * Homebrew: the hint is the first whose package manager the machine has.
   */
  linux?: [manager: string, command: string][];
  page: string;
  /** The oldest version that has the commands the plugin runs, as major and minor, where an older one is about. */
  oldest?: [number, number];
}

/** Whether a version, as `8.18.2`, is older than the oldest that the plugin can use. */
export function isTooOld(version: string, [major, minor]: [number, number]): boolean {
  const [has = 0, hasMinor = 0] = version.split(".").map(Number);
  return has < major || (has === major && hasMinor < minor);
}

export const GIT: Tool = {
  name: "git",
  version: "git --version",
  without: "nothing of the plugin works",
  install: { win32: "winget install --id Git.Git --exact", darwin: "brew install git" },
  linux: [
    ["apt-get", "apt-get install git"],
    ["dnf", "dnf install git"],
    ["pacman", "pacman -S git"],
    ["zypper", "zypper install git"],
    ["apk", "apk add git"],
    ["brew", "brew install git"],
  ],
  page: "https://git-scm.com/downloads",
};

export const GITLEAKS: Tool = {
  name: "gitleaks",
  version: "gitleaks version",
  without: "no scan reads the repository's history for secrets",
  install: { win32: "winget install --id Gitleaks.Gitleaks --exact", darwin: "brew install gitleaks" },
  linux: [["brew", "brew install gitleaks"]],
  page: "https://github.com/gitleaks/gitleaks/releases",
  // `gitleaks git`, which reads a range of commits, came with 8.19.
  oldest: [8, 19],
};

/** GitHub's own tool, which `honsha doctor` asks whether the host protects the default branch. */
export const GH: Tool = {
  name: "gh",
  version: "gh --version",
  without: "nothing here says whether GitHub protects the default branch",
  install: { win32: "winget install --id GitHub.cli --exact", darwin: "brew install gh" },
  // A distribution's package manager needs GitHub's repository added first, in several lines: the page gives them.
  linux: [["brew", "brew install gh"]],
  page: "https://cli.github.com",
};

/**
 * OSV-Scanner, which reads the lockfiles and manifests of most ecosystems against the OSV database: one scanner for
 * the dependencies of a project in any language. It asks api.osv.dev, and so sends it the names and versions of the
 * project's dependencies.
 */
export const OSV: Tool = {
  name: "osv-scanner",
  version: "osv-scanner --version",
  without: "no scan reads the project's dependencies for known vulnerabilities",
  install: { win32: "winget install --id Google.OSVScanner --exact", darwin: "brew install osv-scanner" },
  linux: [
    ["pacman", "pacman -S osv-scanner"],
    ["apk", "apk add osv-scanner"],
    ["brew", "brew install osv-scanner"],
  ],
  page: "https://google.github.io/osv-scanner/installation/",
  // `scan source` came with 2.0.
  oldest: [2, 0],
};

/**
 * The files that name a project's dependencies or set its package manager, by name and in any ecosystem: manifests,
 * lockfiles and the package manager's own settings. A work that changes one has the project's dependencies scanned,
 * and is read for security: this is the one list for both.
 */
export const DEPENDENCY_FILE = new RegExp(
  "(^|/)(" +
    [
      // JavaScript
      "package\\.json|package-lock\\.json|npm-shrinkwrap\\.json|pnpm-lock\\.yaml|pnpm-workspace\\.yaml|yarn\\.lock",
      "bun\\.lockb?|\\.npmrc|\\.yarnrc[^/]*",
      // Python
      "requirements[^/]*\\.txt|pyproject\\.toml|setup\\.(py|cfg)|Pipfile(\\.lock)?|poetry\\.lock|pdm\\.lock|uv\\.lock",
      "pylock\\.toml",
      // Java and Kotlin
      "pom\\.xml|(build|settings)\\.gradle(\\.kts)?|(buildscript-)?gradle\\.lockfile|libs\\.versions\\.toml",
      "verification-metadata\\.xml|gradle-wrapper\\.properties",
      // .NET
      "[^/]*\\.(cs|fs|vb)proj|Directory\\.(Packages|Build)\\.props|packages\\.lock\\.json|packages\\.config",
      "[^/]*deps\\.json|[Nn]u[Gg]et\\.[Cc]onfig",
      // Go, Rust, Ruby, PHP, Swift
      "go\\.(mod|sum)|Cargo\\.(toml|lock)|Gemfile(\\.lock)?|gems\\.(rb|locked)|composer\\.(json|lock)",
      "Package\\.(swift|resolved)",
      // Elixir, Dart, C and C++, R, Haskell
      "mix\\.(exs|lock)|pubspec\\.(yaml|lock)|conanfile\\.(txt|py)|conan\\.lock|renv\\.lock",
      "cabal\\.project(\\.freeze)?|stack\\.yaml(\\.lock)?",
    ].join("|") +
    ")$",
);

/** The version that a tool prints, or null where the tool does not start. */
export function toolVersion(tool: Tool): string | null {
  const result = spawnSync(tool.version, { shell: true, encoding: "utf8" });
  if (result.status !== 0) return null;
  return /\d+\.\d+(?:\.\d+)?/.exec(result.stdout)?.[0] ?? result.stdout.trim().split(/\r?\n/)[0] ?? "";
}

/** Whether the machine has a program, by whether it starts. */
function isOnPath(program: string): boolean {
  return spawnSync(program, ["--version"], { stdio: "ignore" }).error === undefined;
}

/** How the person installs a tool on this machine: a command where the tool's page gives one for it, or the page. */
export function installHint(
  tool: Tool,
  platform: NodeJS.Platform = process.platform,
  has: (program: string) => boolean = isOnPath,
): string {
  const command = platform === "linux" ? tool.linux?.find(([manager]) => has(manager))?.[1] : tool.install[platform];
  return command === undefined ? `see ${tool.page}` : `\`${command}\``;
}

type ScanState =
  | "clean"
  | "findings"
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

const slashes = (path: string): string => path.replaceAll("\\", "/");

export interface SecretScan {
  /** The commits to read, as `git log` takes them (`<base>..HEAD`): a work's own. Without it, the history of every branch. */
  commits?: string;
  /** Gitleaks, and another command in the tests. */
  command?: string;
}

/** Reads commits for secrets: the history of every branch, or the commits that are named. */
export function scanSecrets(
  root: string,
  folder: string,
  { commits, command = GITLEAKS.name }: SecretScan = {},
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
  const result = spawnSync(command, [...args, "--exit-code", String(LEAKS), root], { cwd: root, encoding: "utf8" });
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
  const read = commits === undefined ? "the history" : "the work's commits";
  return { what: "secrets", scanner: GITLEAKS.name, ...readGitleaks(result.status, written, read), log };
}

/** Whether a path is a file that names the project's dependencies. */
export function isDependencyFile(path: string): boolean {
  return DEPENDENCY_FILE.test(path);
}

/**
 * Has OSV-Scanner read the dependencies of the whole repository: every lockfile and manifest that it knows, in any
 * folder that git does not ignore. The command is another in the tests.
 */
export function scanDependencies(root: string, folder: string, command = OSV.name): ScanResult {
  mkdirSync(folder, { recursive: true });
  const report = join(folder, "osv-scanner.json");
  rmSync(report, { force: true });
  const said = join(folder, "osv-scanner.log");
  rmSync(said, { force: true });
  const base = { what: "dependencies", scanner: OSV.name };
  const result = spawnSync(command, ["scan", "source", "--recursive", "--format", "json", "."], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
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

/** Runs every scan over the repository, and keeps what the scanners printed in `folder`. */
export function runScans(root: string, folder: string): ScanResult[] {
  mkdirSync(folder, { recursive: true });
  return [scanSecrets(root, folder), scanDependencies(root, folder)];
}
