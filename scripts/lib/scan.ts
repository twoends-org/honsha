// The scans of a whole repository by tools that the plugin does not carry: its history for secrets, its lockfiles for
// dependencies with a known vulnerability. A tool that is not installed is said, never passed over in silence, and
// what a tool printed stays in git's folder: a finding is read there, and no secret reaches a committed file.

import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { git } from "./git.ts";

export interface Tool {
  name: string;
  /** The command that prints its version. */
  version: string;
  /** What the plugin uses it for, as the end of "without it …". */
  without: string;
  /** How to install it, by platform; elsewhere the page says. */
  install: Partial<Record<NodeJS.Platform, string>>;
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
  page: "https://git-scm.com/downloads",
};

export const GITLEAKS: Tool = {
  name: "gitleaks",
  version: "gitleaks version",
  without: "no scan reads the repository's history for secrets",
  install: { win32: "winget install --id Gitleaks.Gitleaks --exact", darwin: "brew install gitleaks" },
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
  page: "https://cli.github.com",
};

/** The package managers whose own audit reads a lockfile. They come with the project's tools, so they have no install line. */
export const AUDITS: { lockfile: string; tool: Tool; command: string }[] = [
  {
    lockfile: "package-lock.json",
    tool: {
      name: "npm",
      version: "npm --version",
      without: "no scan reads package-lock.json for vulnerable dependencies",
      install: {},
      page: "https://nodejs.org",
    },
    command: "npm audit --json",
  },
  {
    lockfile: "pnpm-lock.yaml",
    tool: {
      name: "pnpm",
      version: "pnpm --version",
      without: "no scan reads pnpm-lock.yaml for vulnerable dependencies",
      install: {
        win32: "npm install --global pnpm",
        darwin: "npm install --global pnpm",
        linux: "npm install --global pnpm",
      },
      page: "https://pnpm.io/installation",
    },
    command: "pnpm audit --json",
  },
];

/** The version that a tool prints, or null where the tool does not start. */
export function toolVersion(tool: Tool): string | null {
  const result = spawnSync(tool.version, { shell: true, encoding: "utf8" });
  if (result.status !== 0) return null;
  return /\d+\.\d+(?:\.\d+)?/.exec(result.stdout)?.[0] ?? result.stdout.trim().split(/\r?\n/)[0] ?? "";
}

export function installHint(tool: Tool, platform: NodeJS.Platform = process.platform): string {
  const command = tool.install[platform];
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

const GRAVITY = ["critical", "high", "moderate", "low", "info"] as const;

/** Reads what `npm audit --json` or `pnpm audit --json` printed: the counts by gravity, or the error. */
export function readAudit(printed: string): Outcome {
  let data: unknown;
  try {
    data = JSON.parse(printed);
  } catch {
    return { state: "failed", detail: "what it printed is no JSON" };
  }
  const audit = data as {
    error?: { code?: unknown; summary?: unknown; message?: unknown } | null;
    metadata?: { vulnerabilities?: Record<string, unknown> | null } | null;
  } | null;
  const counts = audit?.metadata?.vulnerabilities;
  if (counts === undefined || counts === null) {
    const error = audit?.error;
    const said = [error?.code, error?.summary ?? error?.message].filter(
      (part) => typeof part === "string" && part !== "",
    );
    return {
      state: "failed",
      detail: said.length > 0 ? said.join(": ").slice(0, 200) : "it gave no count of vulnerabilities",
    };
  }
  const found = GRAVITY.map((gravity) => [gravity, Number(counts[gravity] ?? 0)] as const).filter(
    ([, count]) => count > 0,
  );
  if (found.length === 0) return { state: "clean", detail: "no dependency with a known vulnerability" };
  const total = found.reduce((sum, [, count]) => sum + count, 0);
  return {
    state: "findings",
    detail: `${plural(total, "finding")} (${found.map(([gravity, count]) => `${count} ${gravity}`).join(", ")})`,
  };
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
  const args = ["git", "--no-banner", "--no-color", "--redact", "--report-format", "json", "--report-path", report];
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

/** Whether a path is a lockfile that a scanner here reads. */
export function isLockfile(path: string): boolean {
  return AUDITS.some(({ lockfile }) => path === lockfile || path.endsWith(`/${lockfile}`));
}

/**
 * Has each lockfile read by its package manager's own audit, which asks the registry that the packages come from:
 * every tracked one, or those of `only`, the paths that a work changed.
 */
export function scanDependencies(root: string, folder: string, only?: string[]): ScanResult[] {
  mkdirSync(folder, { recursive: true });
  const tracked = (git(root, "ls-files") ?? "").split("\n").filter((file) => only?.includes(file) ?? true);
  const results: ScanResult[] = [];
  for (const { lockfile, tool, command } of AUDITS) {
    for (const path of tracked.filter((file) => file === lockfile || file.endsWith(`/${lockfile}`))) {
      const scanner = `${command.replace(" --json", "")} (${path})`;
      const log = join(folder, `${tool.name}-audit-${results.length + 1}.log`);
      const result = spawnSync(command, {
        cwd: join(root, dirname(path)),
        shell: true,
        encoding: "utf8",
        maxBuffer: 256 * 1024 * 1024,
      });
      if (result.status === null || (result.stdout.trim() === "" && toolVersion(tool) === null)) {
        results.push({
          what: "dependencies",
          scanner,
          state: "missing",
          detail: `${tool.name} is not installed, so nothing read ${path} for vulnerable dependencies`,
          log: null,
        });
        continue;
      }
      writeFileSync(
        log,
        result.stderr.trim() === "" ? result.stdout : `${result.stdout}\n--- stderr ---\n${result.stderr}`,
      );
      results.push({ what: "dependencies", scanner, ...readAudit(result.stdout), log: slashes(log) });
    }
  }
  if (results.length > 0 || only !== undefined) return results;
  return [
    {
      what: "dependencies",
      scanner: "",
      state: "nothing",
      detail: `no lockfile that a scanner here reads is tracked (${AUDITS.map((audit) => audit.lockfile).join(", ")})`,
      log: null,
    },
  ];
}

/** Runs every scan over the repository, and keeps what the scanners printed in `folder`. */
export function runScans(root: string, folder: string): ScanResult[] {
  mkdirSync(folder, { recursive: true });
  return [scanSecrets(root, folder), ...scanDependencies(root, folder)];
}
