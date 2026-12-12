// `honsha assess` and `honsha assess record`: the steps of an assessment that need no judgement. An assessment reads
// the whole project, for its security, for the quality of its code, or for both, and is a work like any other, of the
// quick lane: its one change is the reports, on a branch that the person merges. `assess` opens the work with its file
// written, runs the scans and builds the pack that each assessor reads; `record` writes a report from an assessor's
// answer and, once every answer is recorded, writes the work's outcome and commits, so that all a session does is
// start the assessors and carry their answers. What the scanners printed stays in git's folder, never committed.

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  ASSESSMENT_SLUG,
  countedIn,
  isKind,
  keptReport,
  KIND,
  KINDS,
  lastAssessment,
  parseAssessment,
  renderAssessmentPack,
  renderReport,
  type AssessmentPack,
  type Kind,
} from "../lib/assessment.ts";
import { readCard, readIndex } from "../lib/cards.ts";
import { git, mustGit, mustGitNames } from "../lib/git.ts";
import { isObject, readRecord } from "../lib/json.ts";
import { PLUGIN_ROOT } from "../lib/paths.ts";
import {
  awaitWord,
  currentWork,
  projectAt,
  sharedStateFolder,
  stateFolder,
  type CurrentWork,
  type Log,
  type Project,
} from "../lib/project.ts";
import { sensitiveReasons } from "../lib/review.ts";
import { runScans, scanLine, type ScanResult } from "../lib/scan.ts";
import { acceptedSaid, readHoles, type Hole } from "../lib/vulnerabilities.ts";
import { isClosed, nameOfBranch, replaceSection } from "../lib/work.ts";
import { workNew } from "./work.ts";

const slashes = (path: string): string => path.replaceAll("\\", "/");

interface Meta {
  work: string;
  /** The commit that is assessed. */
  head: string;
  kinds: Kind[];
  /** What the scanners said, where security is among the kinds. */
  scans: ScanResult[];
}

function assessmentFolder(root: string, work: string): string {
  return join(stateFolder(root), "assessment", work);
}

/**
 * Where the whole report of an assessment is kept. It outlives the work, and the next assessment reads it from
 * whatever folder it runs in: so it is in the folder of git that every worktree shares, and not in a worktree's own.
 */
function keptAt(root: string, work: string, kind: Kind): string {
  return join(sharedStateFolder(root), keptReport(work, kind));
}

function isAssessment(name: string): boolean {
  return name.endsWith(`-${ASSESSMENT_SLUG}`);
}

/** The kinds that are asked for, in the plugin's order: every one where none is named. */
function kindsOf(named: string[]): Kind[] {
  const unknown = named.filter((each) => !isKind(each));
  if (unknown.length > 0)
    throw new Error(`an assessment is of ${KINDS.join(" or ")}: "${unknown.join(" ")}" is neither`);
  return KINDS.filter((kind) => named.length === 0 || named.includes(kind));
}

/** The work's file with what is the same for every assessment written in. */
function filledIn(text: string, defaultBranch: string, kinds: Kind[]): string {
  const what = kinds.map((kind) => KIND[kind].what).join(" and ");
  return replaceSection(text, "## Intent", [
    `> Assess ${what} of the whole project, as \`${defaultBranch}\` stands. (\`honsha assess\`)`,
    "",
    `The one change is what the assessment reports: ${kinds.map((kind) => `\`${KIND[kind].report}\``).join(" and ")}.`,
    "What it finds is corrected elsewhere: each correction is a work of its own, which the person decides.",
  ]);
}

/** The assessment's work: the one of this branch, or a new one from the default branch. */
function openAssessment(folder: string, today: string, kinds: Kind[], log: Log): CurrentWork {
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
      `a report names the commit that was assessed, and there are changes that are not committed:\n${uncommitted}`,
    );
  }
  const title = `${kinds.join(" and ")} assessment`;
  // What opening the work says is the session's to read: that the default branch may be behind its host, the lessons.
  // Its next step, to write the Intent, is not an assessment's, which writes the Intent itself. A blank line goes on
  // only before a line that is passed on: what `assess` prints after it, the scans or the agents to start, opens with
  // a blank line of its own.
  let blank = false;
  workNew(
    folder,
    { slug: ASSESSMENT_SLUG, lane: "quick", title: title.charAt(0).toUpperCase() + title.slice(1), today },
    (line) => {
      if (line.startsWith("Next:")) return;
      if (line === "") {
        blank = true;
        return;
      }
      if (blank) log("");
      blank = false;
      log(line);
    },
  );
  const work = currentWork(root);
  writeFileSync(join(root, work.path), filledIn(work.text, profile.defaultBranch, kinds));
  return work;
}

/**
 * The last assessment of a kind, from the report that the default branch holds, with where its findings can be read:
 * in the whole report that this machine kept, else in the committed one where it holds them, else nowhere.
 */
function lastRead(root: string, kind: Kind): AssessmentPack["last"] {
  const committed = git(root, "show", `HEAD:${KIND[kind].report}`);
  const last = committed === null ? null : lastAssessment(committed);
  if (last === null) return null;
  const kept = last.work === null ? null : keptAt(root, last.work, kind);
  if (kept !== null && existsSync(kept)) return { ...last, readAt: slashes(kept) };
  return { ...last, readAt: last.whole ? KIND[kind].report : null };
}

/** What the scan of all the dependencies found, or null where it did not read them. */
function holesOf(scans: ScanResult[]): Hole[] | null {
  const scan = scans.find((each) => each.what === "dependencies");
  if (scan === undefined || scan.state === "missing" || scan.state === "failed") return null;
  return scan.state === "findings" && scan.log !== null ? readHoles(readFileSync(scan.log, "utf8"), scan.log) : [];
}

/** The pack of one kind: what its assessor is given to start from. */
function packOf(kind: Kind, { root, profile }: Project, meta: Meta, tracked: string[]): string {
  const base = {
    work: meta.work,
    head: meta.head,
    defaultBranch: profile.defaultBranch,
    language: profile.language,
    tracked,
    last: lastRead(root, kind),
  };
  if (kind === "security") {
    return renderAssessmentPack({
      ...base,
      kind,
      scans: meta.scans,
      accepted: acceptedSaid(profile.acceptedVulnerabilities, holesOf(meta.scans)),
      sensitive: sensitiveReasons(tracked, profile.sensitivePaths, 40),
      cards: [readCard("security")],
    });
  }
  return renderAssessmentPack({
    ...base,
    kind,
    checks: profile.verify,
    principles: readFileSync(join(PLUGIN_ROOT, "core", "first-principles.md"), "utf8"),
    index: readIndex(),
    cards: [readCard("code")],
  });
}

function isScan(value: unknown): value is ScanResult {
  if (!isObject(value)) return false;
  const { what, scanner, state, detail, log } = value;
  return (
    [what, scanner, state, detail].every((field) => typeof field === "string") &&
    (log === null || typeof log === "string")
  );
}

/** Whether an assessment's `meta.json` holds what the plugin writes there, for this work. */
function isMeta(value: unknown, work: string): value is Meta {
  if (!isObject(value)) return false;
  const { head, kinds, scans } = value;
  return (
    value.work === work &&
    typeof head === "string" &&
    /^[0-9a-f]{40,}$/.test(head) &&
    Array.isArray(kinds) &&
    kinds.length > 0 &&
    kinds.every((kind) => typeof kind === "string" && isKind(kind)) &&
    Array.isArray(scans) &&
    scans.every(isScan)
  );
}

/**
 * The record of this work's assessment, or null where none was begun. One that cannot be read is written anew by
 * `honsha assess`, once it is taken away: the reports that were recorded and the answers that are kept are files of
 * their own, and stay.
 */
function readMeta(root: string, work: string): Meta | null {
  const file = join(assessmentFolder(root, work), "meta.json");
  if (!existsSync(file)) return null;
  const again =
    `It is the record of the assessment ${work}: take the file away and run \`honsha assess\` again, with the kinds ` +
    "that it was run with, which the work's title names, and the command writes it anew. The reports already " +
    "recorded and the answers kept are files of their own, and they stay.";
  return readRecord(file, again, (value) => isMeta(value, work));
}

/** The kinds of an assessment whose answer is not recorded yet. */
function notRecorded(root: string, meta: Meta): Kind[] {
  return meta.kinds.filter((kind) => !existsSync(keptAt(root, meta.work, kind)));
}

/**
 * `named` are the kinds asked for, and none asks for every kind; `today` is the day, as `2026-12-06`. It takes no
 * option: there is one way to assess a project.
 */
export function assess(folder: string, named: string[], today: string, log: Log): void {
  const kinds = kindsOf(named);
  const project = projectAt(folder);
  const { root, profile } = project;
  const work = openAssessment(folder, today, kinds, log);
  if (isClosed(work.text))
    throw new Error(`${work.path} is closed: the next assessment is a new work, from ${profile.defaultBranch}`);

  const target = assessmentFolder(root, work.name);
  let meta = readMeta(root, work.name);
  if (meta === null) {
    mkdirSync(target, { recursive: true });
    const head = mustGit(root, "rev-parse", "HEAD");
    const tracked = mustGitNames(root, "ls-files");
    meta = { work: work.name, head, kinds, scans: kinds.includes("security") ? runScans(root, target) : [] };
    for (const kind of kinds) {
      writeFileSync(join(target, `${kind}-pack.md`), packOf(kind, project, meta, tracked));
    }
    writeFileSync(join(target, "meta.json"), `${JSON.stringify(meta, null, 2)}\n`);
    if (meta.scans.length > 0) log("");
    for (const scan of meta.scans) log(scanLine(scan));
  }
  const missing = notRecorded(root, meta);
  log("");
  if (missing.length === 0) {
    log("Every answer of this assessment is recorded: on the person's yes, `honsha work close`.");
    return;
  }
  const one = missing.length === 1;
  log(`Start ${one ? "this agent, with" : "these agents together, each with"} this prompt and nothing more:`);
  for (const kind of missing)
    log(`  honsha:${KIND[kind].agent}   Assessment pack: ${slashes(join(target, `${kind}-pack.md`))}`);
  log("");
  log("An answer is kept as its agent ends: you carry none. When they have ended, run `honsha assess record`.");
}

/** Where an assessor's answer is kept from the end of its agent until it is recorded. */
function keptAnswer(root: string, work: string, kind: Kind): string {
  return join(assessmentFolder(root, work), `${kind}.answer`);
}

/**
 * Keeps what an assessor's agent answered, as the agent gives it, so that the session carries no report. It gives
 * what to tell the agent where the answer is not an assessment of this commit, and null where the answer is kept,
 * where no assessment waits for it, or where an answer is kept already and this one, which is no assessment, comes
 * after the agent delivered.
 */
export function assessKeep(folder: string, kind: Kind, answer: string): string | null {
  const { root } = projectAt(folder);
  const work = nameOfBranch(git(root, "branch", "--show-current") ?? "");
  const meta = work === null || !isAssessment(work) ? null : readMeta(root, work);
  if (work === null || meta === null || !notRecorded(root, meta).includes(kind)) return null;
  const file = keptAnswer(root, work, kind);
  const wrong = (said: string): string | null => (existsSync(file) ? null : said);
  try {
    const { commit } = parseAssessment(answer, kind);
    if (!meta.head.startsWith(commit))
      return wrong(
        `Your assessment names commit ${commit}, and the pack names ${meta.head.slice(0, 7)}. Answer again, in the form that your instructions give.`,
      );
  } catch (error) {
    return wrong(
      `${error instanceof Error ? error.message : String(error)}. Answer again, in the form that your instructions give, with nothing before its first line.`,
    );
  }
  writeFileSync(file, answer);
  return null;
}

/** `honsha assess record`: records the answers that were kept as the assessors ended, and says what comes next. */
export function assessRecordKept(folder: string, today: string, log: Log): void {
  const { root } = projectAt(folder);
  const work = currentWork(root);
  const meta = isAssessment(work.name) ? readMeta(root, work.name) : null;
  if (meta === null) throw new Error("no assessment was begun on this branch: `honsha assess` comes first");
  const missing = notRecorded(root, meta);
  if (missing.length === 0) throw new Error("every answer of this assessment is recorded already");
  const kept = missing.filter((kind) => existsSync(keptAnswer(root, work.name, kind)));
  if (kept.length === 0) {
    throw new Error(
      `no answer is kept for this assessment: start ${missing.map((kind) => `honsha:${KIND[kind].agent}`).join(" and ")} with the prompt that \`honsha assess\` prints and nothing more, and run this when the agent has ended`,
    );
  }
  for (const kind of kept) {
    const file = keptAnswer(root, work.name, kind);
    assessRecord(folder, kind, readFileSync(file, "utf8"), today, log);
    rmSync(file);
  }
}

/**
 * Writes a report from an answer that was kept as its assessor ended. Once every answer of the assessment is recorded
 * it writes the work's outcome, commits, and says what comes next.
 */
export function assessRecord(folder: string, kind: string, answer: string, today: string, log: Log): void {
  const { root, profile } = projectAt(folder);
  const work = currentWork(root);
  const meta = isAssessment(work.name) ? readMeta(root, work.name) : null;
  if (meta === null) throw new Error("no assessment was begun on this branch: `honsha assess` comes first");
  if (isClosed(work.text)) throw new Error(`${work.path} is closed`);
  if (!isKind(kind) || !meta.kinds.includes(kind))
    throw new Error(`this assessment is of ${meta.kinds.join(" and ")}, and "${kind}" is not among them`);

  const assessment = parseAssessment(answer, kind);
  if (!meta.head.startsWith(assessment.commit)) {
    throw new Error(
      `the assessment says that it read ${assessment.commit}, and the pack named ${meta.head.slice(0, 7)}: start the assessor again, with the pack's path alone`,
    );
  }
  // The machine keeps the whole report; a report of security is committed whole only where not everyone can read it.
  const report = { kind, date: today, commit: meta.head, work: work.name, assessment, scans: meta.scans, root };
  const kept = (each: Kind): string => keptAt(root, work.name, each);
  mkdirSync(dirname(kept(kind)), { recursive: true });
  writeFileSync(kept(kind), renderReport({ ...report, whole: true }));
  mkdirSync(dirname(join(root, KIND[kind].report)), { recursive: true });
  writeFileSync(
    join(root, KIND[kind].report),
    renderReport({ ...report, whole: kind !== "security" || !profile.public }),
  );
  const said = (each: Kind): string => countedIn(readFileSync(kept(each), "utf8")).replace(/^none$/, "no finding");
  log(`recorded ${kind}: ${said(kind)}`);
  const missing = notRecorded(root, meta);
  if (missing.length > 0) {
    // Where another answer is kept already, the record that follows this one says where the assessment stands.
    if (missing.some((each) => existsSync(keptAnswer(root, work.name, each)))) return;
    return log(
      `Still to come: ${missing.join(", ")}. Start it as \`honsha assess\` says, then run \`honsha assess record\` again.`,
    );
  }

  // The work's outcome is the same for every assessment but its counts: the reports hold the rest.
  const short = meta.head.slice(0, 7);
  const changed = meta.kinds.map(
    (each) => `- \`${KIND[each].report}\`: the ${each} assessment of commit ${short}, with ${said(each)}.`,
  );
  const found = meta.kinds.some((each) => said(each) !== "no finding");
  const left = [found ? "What was found waits for the person: each correction is a work of its own." : "nothing"];
  writeFileSync(
    join(root, work.path),
    replaceSection(replaceSection(work.text, "### What changed", changed), "### Left over", left),
  );
  const files = [...meta.kinds.map((each) => KIND[each].report), work.path];
  if (mustGit(root, "status", "--porcelain", "--", ...files) !== "") {
    mustGit(root, "add", "--", ...files);
    mustGit(root, "commit", "--message", `docs(assessment): assess ${short}`);
  }
  log(`committed ${files.slice(0, -1).join(", ")}`);
  // The reports are ready for the person: their next message is their word on them, and the close runs on that.
  awaitWord(root, mustGit(root, "rev-parse", "HEAD"));
  log("");
  if (profile.public && meta.kinds.includes("security")) {
    log(
      `The repository is public, so what is committed of its security counts the findings and holds none. Read them in ${slashes(kept("security"))}`,
    );
    log("and tell them to the person in the session alone: write of them in no committed file.");
  }
  log("Next: tell the person what was found, from the gravest, what you would correct first, and what nothing read.");
  log("Correct nothing here: each correction is a work of its own, which the person decides. Stop for their word;");
  log("on their yes, `honsha work close`.");
}
