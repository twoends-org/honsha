// `honsha security assess` and `record`: the steps of a security assessment that need no judgement. An assessment is
// a work like any other, of the quick lane: its one change is the report, on a branch that the person merges.
// `assess` opens the work with its file written, runs the scans and builds the pack that the assessor reads; `record`
// writes the report from the assessor's answer, writes the work's outcome and commits both, so that all a session
// does is start the assessor and carry its answer. What the scanners printed stays in git's folder, never committed.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  ASSESSMENT_SLUG,
  keptReport,
  lastAssessment,
  type AssessmentPack,
  parseAssessment,
  renderAssessmentPack,
  renderReport,
  REPORT_FILE,
} from "../lib/assessment.ts";
import { readCard } from "../lib/cards.ts";
import { git, mustGit } from "../lib/git.ts";
import { currentWork, projectAt, stateFolder, type CurrentWork, type Log } from "../lib/project.ts";
import { findingsLine, sensitiveReasons } from "../lib/review.ts";
import { runScans, scanLine, type ScanResult } from "../lib/scan.ts";
import { isClosed, nameOfBranch, replaceSection } from "../lib/work.ts";
import { workNew } from "./work.ts";

const slashes = (path: string): string => path.replaceAll("\\", "/");

interface Meta {
  work: string;
  /** The commit that is assessed. */
  head: string;
  scans: ScanResult[];
}

function assessmentFolder(root: string, work: string): string {
  return join(stateFolder(root), "security", work);
}

function isAssessment(name: string): boolean {
  return name.endsWith(`-${ASSESSMENT_SLUG}`);
}

/** The work's file with what is the same for every assessment written in. */
function filledIn(text: string, defaultBranch: string): string {
  const intent = [
    `> Assess the security of the whole project, as \`${defaultBranch}\` stands. (\`honsha security assess\`, on the person's request.)`,
  ];
  const scope = [
    "In:",
    "",
    `- \`${REPORT_FILE}\`: the report of the assessment`,
    "",
    "Out:",
    "",
    "- the correction of what the assessment finds: each one is a work of its own, which the person decides",
  ];
  const criteria = [
    "1. The report names the commit that was assessed, what each scan said, and every finding with its severity and its place.",
    "2. Nothing but the report changes.",
  ];
  return replaceSection(
    replaceSection(replaceSection(text, "## Intent", intent), "## Scope", scope),
    "## Acceptance criteria",
    criteria,
  );
}

/** The assessment's work: the one of this branch, or a new one from the default branch. */
function openAssessment(folder: string, today: string, log: Log): CurrentWork {
  const { root, profile } = projectAt(folder);
  const name = nameOfBranch(git(root, "branch", "--show-current") ?? "");
  if (name !== null) {
    if (!isAssessment(name)) {
      throw new Error(
        `the work ${name} is open here, and an assessment is a work of its own: it starts from ${profile.defaultBranch}`,
      );
    }
    return currentWork(root);
  }
  const uncommitted = mustGit(root, "status", "--porcelain");
  if (uncommitted !== "") {
    throw new Error(
      `the report names the commit that was assessed, and there are changes that are not committed:\n${uncommitted}`,
    );
  }
  workNew(folder, { slug: ASSESSMENT_SLUG, lane: "quick", title: "Security assessment", today }, () => {});
  const work = currentWork(root);
  writeFileSync(join(root, work.path), filledIn(work.text, profile.defaultBranch));
  log(`created  ${work.path}`);
  log(`switched to ${work.branch}`);
  return work;
}

/**
 * The last assessment, from the report that the default branch holds, with where its findings can be read: in the
 * whole report that this machine kept, else in the committed one where it holds them, else nowhere.
 */
function lastRead(root: string, committed: string | null): AssessmentPack["last"] {
  const last = committed === null ? null : lastAssessment(committed);
  if (last === null) return null;
  const kept = last.work === null ? null : join(stateFolder(root), keptReport(last.work));
  if (kept !== null && existsSync(kept)) return { ...last, readAt: slashes(kept) };
  return { ...last, readAt: last.whole ? REPORT_FILE : null };
}

/** `today` is the day, as `2026-12-06`. It takes no option: there is one way to assess a project. */
export function securityAssess(folder: string, today: string, log: Log): void {
  const { root, profile } = projectAt(folder);
  const work = openAssessment(folder, today, log);
  if (isClosed(work.text))
    throw new Error(`${work.path} is closed: the next assessment is a new work, from ${profile.defaultBranch}`);

  const target = assessmentFolder(root, work.name);
  const pack = slashes(join(target, "pack.md"));
  if (!existsSync(join(target, "meta.json"))) {
    const head = mustGit(root, "rev-parse", "HEAD");
    const tracked = mustGit(root, "ls-files")
      .split("\n")
      .filter((file) => file !== "");
    const scans = runScans(root, target);
    const earlier = git(root, "show", `HEAD:${REPORT_FILE}`);
    writeFileSync(
      join(target, "pack.md"),
      renderAssessmentPack({
        work: work.name,
        head,
        defaultBranch: profile.defaultBranch,
        language: profile.language,
        tracked,
        scans,
        sensitive: sensitiveReasons(tracked, profile.sensitivePaths, 40),
        last: lastRead(root, earlier),
        cards: ["security", ...profile.packs].map(readCard),
      }),
    );
    const meta: Meta = { work: work.name, head, scans };
    writeFileSync(join(target, "meta.json"), `${JSON.stringify(meta, null, 2)}\n`);
    for (const scan of scans) log(scanLine(scan));
  }
  log("");
  log("Start this agent, with this prompt and nothing more:");
  log(`  honsha:security-assessor   Assessment pack: ${pack}`);
  log("");
  log("Then pipe its answer, whole and unchanged, to:");
  log("  honsha security record");
}

/** `honsha security record`: writes the project's report from the assessor's answer, and says what comes next. */
export function securityRecord(folder: string, answer: string, today: string, log: Log): void {
  const { root, profile } = projectAt(folder);
  const work = currentWork(root);
  const target = assessmentFolder(root, work.name);
  if (!isAssessment(work.name) || !existsSync(join(target, "meta.json"))) {
    throw new Error("no assessment was begun on this branch: `honsha security assess` comes first");
  }
  if (isClosed(work.text)) throw new Error(`${work.path} is closed`);
  const meta = JSON.parse(readFileSync(join(target, "meta.json"), "utf8")) as Meta;
  const assessment = parseAssessment(answer);
  if (!meta.head.startsWith(assessment.commit)) {
    throw new Error(
      `the assessment says that it read ${assessment.commit}, and the pack named ${meta.head.slice(0, 7)}: start the assessor again, with the pack's path alone`,
    );
  }
  // The machine keeps the whole report; the repository commits it whole only where not everyone can read it.
  const report = { date: today, commit: meta.head, work: work.name, assessment, scans: meta.scans, root };
  const kept = join(stateFolder(root), keptReport(work.name));
  writeFileSync(kept, renderReport({ ...report, whole: true }));
  mkdirSync(dirname(join(root, REPORT_FILE)), { recursive: true });
  writeFileSync(join(root, REPORT_FILE), renderReport({ ...report, whole: !profile.public }));
  // The work's outcome is the same for every assessment but its counts: the report holds the rest.
  const found = findingsLine(assessment.findings);
  const counted = found === "" ? "no finding" : found.trim().slice(1, -1);
  const changed = [`\`${REPORT_FILE}\` holds the assessment of commit ${meta.head.slice(0, 7)}: ${counted}.`];
  const left = [
    found === "" ? "nothing" : "What was found waits for the person: each correction is a work of its own.",
  ];
  const outcome = replaceSection(
    replaceSection(replaceSection(work.text, "### What changed", changed), "### Deviations", ["none"]),
    "### Left over",
    left,
  );
  writeFileSync(join(root, work.path), outcome);
  if (mustGit(root, "status", "--porcelain", "--", REPORT_FILE, work.path) !== "") {
    mustGit(root, "add", "--", REPORT_FILE, work.path);
    mustGit(root, "commit", "--message", `docs(security): assess ${meta.head.slice(0, 7)}`);
  }
  log(`committed ${REPORT_FILE}: ${counted}`);
  log("");
  if (profile.public) {
    log(
      `The repository is public, so what is committed counts the findings and holds none. Read them in ${slashes(kept)}`,
    );
    log("and tell them to the person in the session alone: write of them in no committed file.");
  }
  log("Next: tell the person the findings from the gravest, which you would correct first, and what no scan read.");
  log("Correct nothing here: each correction is a work of its own, which the person decides. Stop for their word;");
  log("on their yes, `honsha work close`.");
}
