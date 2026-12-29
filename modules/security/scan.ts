// The scans of a whole repository by tools that the plugin does not carry: gitleaks for secrets, OSV-Scanner for
// dependencies with a known vulnerability. A tool that is not installed is said, never passed over in silence, and what
// one printed stays out of the project's files, so that no secret is committed.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { contentsOf, git, type GitApart, gitApart, gitValue, importInto, writePatches } from "../../base/git.ts";
import { isDependencyFile, isPassedOver } from "../../base/manifests.ts";
import { spawnSync, gitStarterEnvironment, isThere } from "../../base/programs.ts";
import { stateFolder } from "../../base/project.ts";
import { asCode, asPath, slashes, shownName } from "../../base/text.ts";
import { ADDED, type Added, placed, writeAdded } from "./passed-over.ts";
import { GITLEAKS, OSV } from "./tools.ts";

type ScanState =
  | "clean"
  | "findings"
  /** The scanner found nothing in what git showed it, which was not all: `detail` says what was not read. */
  | "partial"
  /** The scanner ran and did not end as a scan does: nothing is known. */
  | "failed"
  | "missing"
  /** The repository holds nothing that the scanner reads. */
  | "nothing";

export interface ScanResult {
  /** `secrets` or `dependencies`. */
  what: string;
  scanner: string;
  state: ScanState;
  /** The findings counted, why it failed, or what its absence leaves unread. */
  detail: string;
  /**
   * The file with what the scanner printed, as an absolute path with forward slashes, or null where there is none to
   * read.
   */
  log: string | null;
}

type Outcome = Pick<ScanResult, "state" | "detail">;

/** Gitleaks is asked to end with this for a leak: by itself it gives 1 for a leak and for an error alike. */
const LEAKS = 3;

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
    detail: `${plural(leaks.length, "finding")}, by the ${rules.size === 1 ? "rule" : "rules"} ${[...rules]
      .toSorted()
      .map((rule) => asCode(shownName(rule)))
      .join(", ")}`,
  };
}

/** The gravest first: `graver` goes by this order. */
const GRAVITY = ["critical", "high", "medium", "low", "unrated"] as const;
export type Gravity = (typeof GRAVITY)[number];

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

/** Counts the `groups`, each of which holds the names that the databases give to one hole. */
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

export const logSaid = (log: string | null): string => (log === null ? "" : `: ${asCode(log)}`);

export function scanLine({ what, scanner, state, detail, log }: ScanResult): string {
  const where = state === "clean" ? "" : logSaid(log);
  if (state === "missing" || state === "nothing") return `${what}: ${detail}`;
  if (state === "failed")
    return `${what}, ${scanner}: it did not run to its end, so nothing is known (${detail})${where}`;
  return `${what}, ${scanner}: ${detail}${where}`;
}

export function missingScanner(scans: ScanResult[]): string | null {
  return scans.some(({ state }) => state === "missing")
    ? "Install no scanner yourself: `honsha doctor` says how the person does."
    : null;
}

/** OSV-Scanner asks a service, which may not answer. */
const SCAN_MS = 10 * 60 * 1000;

const whyNoAnswer = (scanner: string, error: NodeJS.ErrnoException, limitMs: number): string =>
  error.code === "ETIMEDOUT"
    ? `${scanner} had not ended after ${limitMs / 1000} s, and was stopped`
    : `${scanner} did not start`;

interface SecretScan {
  /** As `git log` takes them, `<base>..HEAD`. Without it, the history of every branch. */
  commits?: string;
  command?: string;
  limitMs?: number;
}

/**
 * Not by the scanner's Fingerprint in a `.gitleaksignore`, which neither scan reads: the one of a commit is no more once
 * the change goes out as another commit, and the one of a staged line silences whatever comes to stand there. The entry
 * names no rule, since what one lets through another takes for its own. `pre-commit` says the same words.
 */
export const LET_THROUGH =
  'an entry [[allowlists]] of .gitleaks.toml, under [extend] with useDefault = true, that names the file in paths, with (b/)? before it where the finding writes b/ there, and the value in regexes, both whole, from ^ to $, with condition = "AND". For a file that gitleaks passes over by its name, as a lockfile or an image, and for one that holds a NUL, as a text in UTF-16, or takes the place of such a one, the entry holds the value alone, since it is read under another name; one that holds UTF-16 beside another encoding is first saved in one. No .gitleaksignore is read';

/** Told to gitleaks, which looks for it where it scans, but where the environment names one: that one goes first. */
function configuration(root: string): string[] {
  const file = join(root, ".gitleaks.toml");
  const { GITLEAKS_CONFIG: named, GITLEAKS_CONFIG_TOML: given } = process.env;
  return named || given || !existsSync(file) ? [] : ["--config", file];
}

/** A stash that holds untracked files is a merge of more than two branches too, and no part of the history. */
function manyMerged(root: string, commits: string | undefined): string[] {
  const among = commits === undefined ? ["--exclude=refs/stash", "--all"] : [commits];
  const merge = git(root, "rev-list", "--min-parents=3", "--max-count=1", ...among);
  if (!merge) return [];
  return [
    `but git shows nothing of what ${merge.slice(0, 12)} adds, a merge of more than two branches: made again, it is one merge for each`,
  ];
}

/** Gitleaks hides in a match the one value that it took, and another may stand beside it: so only its name stays. */
function withNameAlone(leak: unknown): unknown {
  const { Match: match, ...said } = leak as Record<string, unknown>;
  const name = /(?<![\w.-])[A-Za-z_.-]+["'`]? *[:=]+ *["'`]?(?=REDACTED)/.exec(String(match))?.[0] ?? "";
  return { ...said, Match: `${name}REDACTED` };
}

interface Asking {
  root: string;
  command: string;
  apart: GitApart;
  limitMs: number;
}

type Answer =
  /** The report is null where it cannot be read, and names each finding's file and commit. */
  | { status: 0 | typeof LEAKS; leaks: unknown[] | null }
  /** `printed` is what says why. */
  | { status: "missing" | "failed"; detail: string; printed: string };

/**
 * Runs gitleaks on what `git log` shows in the folder apart. Without `--ignore-gitleaks-allow`
 * a comment on the secret's own line would silence it, in a file that nobody reads for security. `LET_THROUGH` goes in a
 * file that the security reviewer always reads.
 */
function askGitleaks(log: string[], { root, command, apart, limitMs }: Asking): Answer {
  const report = join(apart.folder, "report.json");
  rmSync(report, { force: true });
  const args = [
    "git",
    `--log-opts=${log.join(" ")}`,
    // Else it reads the address of the remote, for links, and says as an error that it cannot read one of some forms.
    "--platform",
    "none",
    ...configuration(root),
    "--no-banner",
    "--no-color",
    "--redact",
    "--ignore-gitleaks-allow",
    "--log-level",
    "error",
    "--exit-code",
    String(LEAKS),
    "--report-format",
    "json",
    "--report-path",
    report,
    // It reads the `.gitleaksignore` of the folder that it scans, whatever it is told.
    "--gitleaks-ignore-path",
    apart.folder,
    apart.folder,
  ];
  const { error, status, stdout, stderr } = spawnSync(command, args, {
    cwd: root,
    encoding: "utf8",
    timeout: limitMs,
    env: { ...process.env, ...apart.environment },
  });
  // Only a command that is not there is "not installed": one that is there and does not start has failed.
  if (error && (error as NodeJS.ErrnoException).code === "ENOENT") {
    const detail = `${GITLEAKS.name} is not installed, so ${GITLEAKS.without} (\`honsha doctor\` says how to install it)`;
    return { status: "missing", detail, printed: "" };
  }
  if (error) return { status: "failed", detail: whyNoAnswer(GITLEAKS.name, error, limitMs), printed: error.message };
  const printed = `${stdout}${stderr}`;
  if (status !== 0 && status !== LEAKS) {
    return { status: "failed", detail: `it ended with code ${status ?? "none"}`, printed };
  }
  // Where git fails under it, or warns of something, gitleaks may drop what it found and end with 0 all the same: it says
  // errors alone here, so whatever it said is one.
  if (status === 0 && stderr.trim() !== "") {
    const detail = "git failed under it, or warned of something, and it may have dropped what it found";
    return { status: "failed", detail, printed };
  }
  try {
    return { status, leaks: JSON.parse(readFileSync(report, "utf8")) };
  } catch {
    return { status, leaks: null };
  }
}

function tooLarge([first, ...others]: Added[]): string[] {
  if (first === undefined) return [];
  const count = plural(others.length + 1, "binary file");
  return [
    `but ${count} of more than 100 MB not read, as ${asPath(first.file)} of ${first.commit.slice(0, 12)}: such a file is kept outside git, as by Git LFS`,
  ];
}

function answersOf(asking: Asking): { answers: Answer[]; large: string[] } {
  const { folder, log } = asking.apart;
  const first = askGitleaks(log, asking);
  if (typeof first.status === "string") return { answers: [first], large: [] };
  const patches = join(folder, "patches");
  writePatches(asking.apart, patches, "--unified=0", "--format=commit %H");
  const added = writeAdded(patches, folder, (hashes) => contentsOf(asking.apart, hashes));
  const large = tooLarge(added.unread);
  if (added.files.length === 0) return { answers: [first], large };
  for (const stream of added.streams) importInto(asking.apart, stream);
  // What git showed as text it is to show again, whatever stands in the lines taken by themselves.
  writeFileSync(join(folder, "info", "attributes"), "* diff\n");
  const second = askGitleaks([`--branches=${ADDED}`], asking);
  if (typeof second.status === "string" || second.leaks === null) return { answers: [first, second], large };
  return { answers: [first, { ...second, leaks: placed(second.leaks, added.files) }], large };
}

/**
 * The folder of git's own that this process makes for a scan. It may come to hold a secret of the commits, so that of a
 * process that was killed goes at the next scan, whatever that reads.
 */
function folderApart(root: string): string {
  const state = stateFolder(root);
  for (const name of existsSync(state) ? readdirSync(state) : []) {
    const pid = /^apart-(\d+)$/.exec(name)?.[1];
    if (pid !== undefined && !isThere(Number(pid)))
      rmSync(join(state, name), { recursive: true, force: true, maxRetries: 10 });
  }
  return join(state, `apart-${process.pid}`);
}

export function scanSecrets(
  root: string,
  folder: string,
  { commits, command = GITLEAKS.name, limitMs = SCAN_MS }: SecretScan = {},
): ScanResult {
  mkdirSync(folder, { recursive: true });
  const report = join(folder, "gitleaks.json");
  rmSync(report, { force: true });
  const said = join(folder, "gitleaks.log");
  rmSync(said, { force: true });
  const base = { what: "secrets", scanner: GITLEAKS.name };
  let apart: string | null = null;
  let answers: Answer[];
  let large: string[] = [];
  try {
    apart = folderApart(root);
    ({ answers, large } = answersOf({ root, command, apart: gitApart(root, apart, limitMs, commits), limitMs }));
  } catch (error) {
    const printed = error instanceof Error ? error.message : String(error);
    answers = [{ status: "failed", detail: "git did not give it all that it had to read", printed }];
  } finally {
    // A gitleaks that was stopped may leave behind a git, which ends soon after it.
    if (apart !== null) rmSync(apart, { recursive: true, force: true, maxRetries: 10 });
  }
  const leaks: (unknown[] | null)[] = [];
  for (const answer of answers) {
    if (typeof answer.status !== "string") leaks.push(answer.leaks);
    else if (answer.status === "missing") return { ...base, state: "missing", detail: answer.detail, log: null };
    else {
      writeFileSync(said, `${answer.printed.trimEnd()}\n`);
      return { ...base, state: "failed", detail: answer.detail, log: slashes(said) };
    }
  }
  const written = leaks.includes(null) ? null : JSON.stringify(leaks.flat().map(withNameAlone), null, 1);
  if (written !== null) writeFileSync(report, `${written}\n`);
  const status = answers.some((answer) => answer.status === LEAKS) ? LEAKS : 0;
  const { state, detail } = readGitleaks(
    status,
    written,
    commits === undefined ? "the history" : "the change's commits",
  );
  const log = written === null ? null : slashes(report);
  const unread = [...manyMerged(root, commits), ...large];
  if (unread.length === 0) return { ...base, state, detail, log };
  const more = [detail, ...unread].join(", ");
  return state === "clean"
    ? { ...base, state: "partial", detail: more, log: null }
    : { ...base, state, detail: more, log };
}

/**
 * With `--cached` the ignored files that git holds all the same, with `--others` those that it does not hold. None
 * where git reads no repository there: the scanner then says what it can read.
 */
function ignoredBy(root: string, which: "--cached" | "--others"): string[] {
  try {
    const listed = gitValue(root, "ls-files", "-z", which, "--ignored", "--exclude-standard", "--directory");
    return (listed ?? "").split("\0").filter((name) => name !== "");
  } catch {
    return [];
  }
}

export function scanDependencies(
  root: string,
  folder: string,
  command = OSV.name,
  more: readonly string[] = [],
  limitMs = SCAN_MS,
): ScanResult {
  mkdirSync(folder, { recursive: true });
  const report = join(folder, "osv-scanner.json");
  rmSync(report, { force: true });
  const said = join(folder, "osv-scanner.log");
  rmSync(said, { force: true });
  const base = { what: "dependencies", scanner: OSV.name };
  // OSV-Scanner passes over a file that git ignores, also where git holds it or it is given by its name. `--no-ignore`
  // has it read whatever lies there, as the packages installed, so it is given only where nothing ignored does, as in a
  // copy of a commit.
  const ignored = ignoredBy(root, "--cached").filter((path) => isDependencyFile(path) && !isPassedOver(path));
  const whole = ignored.length > 0 && ignoredBy(root, "--others").length === 0;
  if (ignored.length > 0 && !whole) {
    const detail = `git holds and ignores ${ignored.map(asPath).join(", ")}, and ${OSV.name} passes over what git ignores: have .gitignore leave it, or take it out of git`;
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
      timeout: limitMs,
      env: gitStarterEnvironment(),
    },
  );
  if (result.error && (result.error as NodeJS.ErrnoException).code === "ENOENT") {
    const detail = `${OSV.name} is not installed, so ${OSV.without} (\`honsha doctor\` says how to install it)`;
    return { ...base, state: "missing", detail, log: null };
  }
  if (result.error) {
    writeFileSync(said, `${result.error.message}\n`);
    return { ...base, state: "failed", detail: whyNoAnswer(OSV.name, result.error, limitMs), log: slashes(said) };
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

export function scanPackages(root: string, folder: string, command = OSV.name): ScanResult {
  return scanDependencies(root, folder, command, ["--all-packages"]);
}

export function runScans(root: string, folder: string): ScanResult[] {
  mkdirSync(folder, { recursive: true });
  return [scanSecrets(root, folder), scanDependencies(root, folder)];
}
