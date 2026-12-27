// `honsha assess` and `honsha assess record`: the steps of an assessment that need no judgement. An assessment reads
// the whole project, by one agent or more, and its one change is their reports. `assess` opens that change, has each
// module measure what its assessor cannot, and builds the packs; `record` writes a report from each answer and, once
// every one is recorded, commits them. What was printed meanwhile stays in git's folder, never committed.

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { startLines } from "../../base/agents.ts";
import { keepFirst } from "../../base/answers.ts";
import { cardsFor } from "../../base/cards.ts";
import { refuseLink } from "../../base/files.ts";
import { mustGit, mustGitNames } from "../../base/git.ts";
import { isObject, readRecord } from "../../base/json.ts";
import { keeperOf } from "../../base/keeper.ts";
import type { Assessor, OwnChange } from "../../base/module.ts";
import {
  type Log,
  machineFolders,
  type Project,
  projectAt,
  sharedStateFolder,
  stateFolder,
} from "../../base/project.ts";
import {
  heldBecause,
  isReadersKept,
  keptReaders,
  NOT_SAID_PUBLIC,
  type ReadersKept,
  askReaders,
  readersFor,
  unknownReaders,
  UNSAID,
} from "../../base/readers.ts";
import { slashes, opening } from "../../base/text.ts";
import {
  type AssessmentPack,
  countedIn,
  keptReport,
  parseAssessment,
  renderAssessmentPack,
  renderReport,
  saysNone,
} from "./assessment.ts";
import { assessorsOn, standingsOf } from "./reports.ts";

/** What the change of an assessment is called, whatever it assesses. */
const SLUG = "assessment";

interface Meta {
  /** The change's name. */
  name: string;
  /** The commit that is assessed. */
  head: string;
  kinds: string[];
  /** What was run for each kind, one line each, for its report. */
  measured: Record<string, string[]>;
  /** What the host said of who reads the repository when the assessment began, where it was asked: `heldBecause`. */
  readers?: ReadersKept;
}

const assessmentFolder = (root: string, name: string): string => join(stateFolder(root), "assessment", name);
const metaFile = (root: string, name: string): string => join(assessmentFolder(root, name), "meta.json");
const packPath = (root: string, name: string, kind: string): string =>
  slashes(join(assessmentFolder(root, name), `${kind}-pack.md`));
/** Where an assessor's answer is kept from the end of its agent until it is recorded. */
const answerFile = (root: string, name: string, kind: string): string =>
  join(assessmentFolder(root, name), `${kind}.answer`);

/**
 * Where the whole report of an assessment is kept. It outlives the change, and the next assessment reads it from
 * whatever folder it runs in: so it is in the folder of git that every worktree shares, and not in a worktree's own.
 */
const keptAt = (root: string, name: string, kind: string): string =>
  join(sharedStateFolder(root), keptReport(name, kind));

/**
 * The assessors that are asked for, each by what it assesses. Where none is named, those of the assessment that is under
 * way; and where none is, every one but those whose assessment the profile asks not to have, by 0 days: named, one of
 * them is made all the same.
 */
function assessorsNamed(project: Project, named: string[]): Assessor[] {
  const all = assessorsOn(project);
  if (all.length === 0) throw new Error("no module that assesses a project is on in this one");
  const unknown = named.filter((each) => all.every(({ kind }) => kind !== each));
  if (unknown.length > 0)
    throw new Error(
      `an assessment here is of ${all.map(({ kind }) => kind).join(" or ")}: "${unknown.join(" ")}" is not`,
    );
  if (named.length > 0) return all.filter(({ kind }) => named.includes(kind));
  const going = underWay(project)?.meta.kinds ?? [];
  const asked = all.filter((assessor) =>
    going.length > 0 ? going.includes(assessor.kind) : assessor.days(project) > 0,
  );
  if (asked.length === 0) {
    throw new Error(
      `the profile asks for no assessment, by 0 days for each: \`honsha assess ${all[0]?.kind}\` makes one that the person asks for`,
    );
  }
  return asked;
}

const isLines = (each: unknown): boolean => Array.isArray(each) && each.every((line) => typeof line === "string");

/** Whether an assessment's `meta.json` holds what the plugin writes there, for this change. */
export function isMeta(value: unknown, name: string): value is Meta {
  if (!isObject(value)) return false;
  const { head, kinds, measured, readers } = value;
  return (
    (readers === undefined || isReadersKept(readers)) &&
    value.name === name &&
    typeof head === "string" &&
    /^[0-9a-f]{40,}$/.test(head) &&
    Array.isArray(kinds) &&
    kinds.length > 0 &&
    kinds.every((kind) => typeof kind === "string" && /^[a-z][a-z-]*$/.test(kind)) &&
    isObject(measured) &&
    kinds.every((kind) => isLines(measured[kind as string]))
  );
}

/**
 * The record of a change's assessment, or null where none was begun. One that cannot be read is written anew by
 * `honsha assess`, once it is taken away: the reports that were recorded and the answers that are kept are files of
 * their own, and stay.
 */
function readMeta(root: string, name: string): Meta | null {
  const file = metaFile(root, name);
  if (!existsSync(file)) return null;
  const again =
    `It is the record of the assessment ${name}: take the file away and run \`honsha assess\` again, with the kinds ` +
    "that it was run with, and the command writes it anew. The reports already recorded and the answers kept are " +
    "files of their own, and they stay.";
  return readRecord(file, again, (value) => isMeta(value, name));
}

/** The kinds of an assessment whose answer is not recorded yet. */
const notRecorded = (root: string, meta: Meta): string[] =>
  meta.kinds.filter((kind) => !existsSync(keptAt(root, meta.name, kind)));

/** The assessment that is under way where the project is, with its change, or null. */
function underWay(project: Project): { change: OwnChange; meta: Meta } | null {
  const change = keeperOf(project).ownOpen(project, SLUG);
  const meta = change === null ? null : readMeta(project.root, change.name);
  return change === null || meta === null ? null : { change, meta };
}

/** The same, where another change is open: none is under way, and nobody is stopped. */
function waitingFor(project: Project, agent: string): { assessor: Assessor; meta: Meta } | null {
  const assessor = assessorsOn(project).find((each) => each.agent === agent);
  if (assessor === undefined || !keeperOf(project).isOwn(project, SLUG)) return null;
  const going = underWay(project);
  if (going === null || !notRecorded(project.root, going.meta).includes(assessor.kind)) return null;
  return { assessor, meta: going.meta };
}

/**
 * Before what is confidential is assessed in a project on a host that the plugin knows, the host is asked who can read the repository, where
 * the profile does not say that anyone can: the report would then be committed whole, for everyone to read. Such a
 * repository stops the assessment; an answer that cannot be had is said, and stops nothing: the report is then
 * committed as where anyone can read it. It gives the answer as the assessment's record keeps it, and nothing where
 * the host is not asked.
 */
function heldToReaders(project: Project, readers: typeof askReaders, log: Log): ReadersKept | undefined {
  const found = readersFor(project, readers);
  if (found === undefined) return undefined;
  if (found === "anyone") {
    throw new Error(`${NOT_SAID_PUBLIC}. Nothing was assessed: stop and tell the person`);
  }
  if (found !== "some") {
    log(
      `${found === "unsaid" ? UNSAID : unknownReaders(found.unknown)}: the security report is committed with the count of its findings alone, and kept whole on this machine`,
    );
  }
  return keptReaders(found);
}

/**
 * The last assessment of a kind, with where its findings can be read: in the whole report that this machine kept, else
 * in the committed one where it holds them, else nowhere.
 */
function lastRead(project: Project, assessor: Assessor): AssessmentPack["last"] {
  const last = standingsOf(project).find((each) => each.assessor === assessor)?.last ?? null;
  if (last === null) return null;
  const kept = last.change === null ? null : keptAt(project.root, last.change, assessor.kind);
  if (kept !== null && existsSync(kept)) return { ...last, readAt: slashes(kept) };
  return { ...last, readAt: last.whole ? assessor.report : null };
}

/** Opens the change that the reports will be, or takes up the one that is open. */
function openAssessment(project: Project, assessors: Assessor[], now: Date, log: Log): OwnChange {
  const { root, profile } = project;
  const keeper = keeperOf(project);
  const open = keeper.ownOpen(project, SLUG);
  if (open?.ended === true)
    throw new Error(`${open.name} is closed: the next assessment is a new one, from ${profile.defaultBranch}`);
  if (open !== null) return open;
  const uncommitted = mustGit(root, "status", "--porcelain");
  if (uncommitted !== "") {
    throw new Error(
      `a report names the commit that was assessed, and there are changes that are not committed:\n${uncommitted}`,
    );
  }
  const title = `${assessors.map(({ kind }) => kind).join(" and ")} assessment`;
  const intent = [
    `> Assess ${assessors.map(({ what }) => what).join(" and ")} of the whole project, as \`${profile.defaultBranch}\` stands. (\`honsha assess\`)`,
    "",
    `The one change is what the assessment reports: ${assessors.map(({ report }) => `\`${report}\``).join(" and ")}.`,
    `What it finds is corrected elsewhere: each correction is ${keeper.elsewhere}, which the person decides.`,
  ];
  return keeper.own(project, { slug: SLUG, title: title.charAt(0).toUpperCase() + title.slice(1), intent }, now, log);
}

/** Measures what the assessors cannot, and writes their packs and the record of the assessment. */
function begin(project: Project, name: string, assessors: Assessor[], found: ReadersKept | undefined, log: Log): Meta {
  const { root, profile } = project;
  const folder = assessmentFolder(root, name);
  mkdirSync(folder, { recursive: true });
  const head = mustGit(root, "rev-parse", "HEAD");
  const tracked = mustGitNames(root, "ls-files");
  const { defaultBranch, language } = profile;
  const measured: Meta["measured"] = {};
  for (const assessor of assessors) {
    const { said, pack, tell } = assessor.measure(project, folder);
    measured[assessor.kind] = said;
    const own = [...pack, ...assessor.pack(project, tracked)];
    const [last, cards] = [lastRead(project, assessor), cardsFor(profile, [assessor.agent])];
    writeFileSync(
      packPath(root, name, assessor.kind),
      renderAssessmentPack({ name, kind: assessor.kind, head, defaultBranch, language, tracked, last, own, cards }),
    );
    if (said.length > 0) log("");
    for (const line of said) log(line);
    if (tell !== null) log(tell);
  }
  const kinds = assessors.map(({ kind }) => kind);
  // The first answer of the host stays with the assessment: its reports are all committed by the one rule.
  const meta: Meta = { name, head, kinds, measured, ...(found === undefined ? {} : { readers: found }) };
  writeFileSync(metaFile(root, name), `${JSON.stringify(meta, null, 2)}\n`);
  return meta;
}

/**
 * `named` are the kinds asked for, as `assessorsNamed` reads them; `now` is when the assessment's change is opened. It
 * takes no option: there is one way to assess a project. `readers` asks the host who can read the repository, another
 * in a test alone.
 */
export function assess(folder: string, named: string[], now: Date, log: Log, readers = askReaders): void {
  const project = projectAt(folder);
  const { root } = project;
  const assessors = assessorsNamed(project, named);
  const found = assessors.some(({ confidential }) => confidential) ? heldToReaders(project, readers, log) : undefined;
  const change = openAssessment(project, assessors, now, log);
  const meta = readMeta(root, change.name) ?? begin(project, change.name, assessors, found, log);
  const missing = notRecorded(root, meta);
  log("");
  // Named, or, where none is, asked for by the profile: what this assessment does not read is said.
  const asked = named.length > 0 ? assessors : assessorsOn(project).filter((assessor) => assessor.days(project) > 0);
  const wanted = asked.map(({ kind }) => kind).filter((kind) => !meta.kinds.includes(kind));
  if (wanted.length > 0)
    log(
      `The assessment under way is of ${meta.kinds.join(" and ")}: it ends first, and that of ${wanted.join(" and ")} is another.`,
    );
  if (missing.length === 0) return log(`Every answer of this assessment is recorded: ${change.next}.`);
  const waiting = assessorsOn(project).filter(({ kind }) => missing.includes(kind));
  const agents = waiting.map(({ agent, kind }) => ({ agent, pack: packPath(root, change.name, kind) }));
  for (const line of startLines(agents)) log(line);
  log("");
  log("An answer is kept as its agent ends: you carry none. When they have ended, run `honsha assess record`.");
}

/** The pack that waits for an assessor in a project, the one that its agent starts with there, or null. */
export function assessPack(project: Project, agent: string): string | null {
  const waiting = waitingFor(project, agent);
  return waiting === null ? null : packPath(project.root, waiting.meta.name, waiting.assessor.kind);
}

/**
 * Keeps what an assessor's agent answered, as the agent gives it, so that the session carries no report. It gives
 * what to tell the agent where the answer is not an assessment of this commit, and null where the answer is kept,
 * where no assessment waits for it, or where an answer is kept already, as a reviewer's is.
 */
export function assessKeep(project: Project, agent: string, answer: string): string | null {
  const waiting = waitingFor(project, agent);
  if (waiting === null) return null;
  const { assessor, meta } = waiting;
  const file = answerFile(project.root, meta.name, assessor.kind);
  return keepFirst(file, answer, meta.head, "assessment", (each) => parseAssessment(each, assessor).commit);
}

/** Writes a report from an answer, whole on this machine and, where it may be, whole in the repository. */
function writeReport(project: Project, meta: Meta, assessor: Assessor, today: string, log: Log): void {
  const { root, profile } = project;
  const { kind, title, report: place } = assessor;
  const file = answerFile(root, meta.name, kind);
  const assessment = parseAssessment(readFileSync(file, "utf8"), assessor);
  if (!meta.head.startsWith(assessment.commit)) {
    throw new Error(
      `the assessment says that it read ${assessment.commit}, and the pack named ${meta.head.slice(0, 7)}: start the assessor again, with the pack's path alone`,
    );
  }
  const report = {
    title,
    kind,
    date: today,
    commit: meta.head,
    change: meta.name,
    assessment,
    measured: meta.measured[kind] ?? [],
    folders: machineFolders(root),
  };
  const kept = keptAt(root, meta.name, kind);
  // Asked before either copy is written: the branch that is assessed may hold the report's place as a link.
  refuseLink(root, place, "a report of an assessment");
  const held = assessor.confidential ? heldBecause(profile.public, meta.readers) : null;
  mkdirSync(dirname(join(root, place)), { recursive: true });
  writeFileSync(join(root, place), renderReport({ ...report, held, unsaid: assessor.unsaid }));
  // Last, since its being there is what says that the answer is recorded.
  mkdirSync(dirname(kept), { recursive: true });
  writeFileSync(kept, renderReport({ ...report, held: null }));
  rmSync(file);
  log(`recorded ${kind}: ${foundIn(root, meta, kind)}`);
}

const foundIn = (root: string, meta: Meta, kind: string): string =>
  countedIn(readFileSync(keptAt(root, meta.name, kind), "utf8")).replace(/^none$/, "no finding");

/** Records the answers that were kept as the assessors ended and, after the last one, commits the reports. */
export function assessRecord(folder: string, today: string, log: Log): void {
  const project = projectAt(folder);
  const { root, profile } = project;
  const going = underWay(project);
  if (going === null) throw new Error("no assessment is under way here: `honsha assess` comes first");
  const { change, meta } = going;
  if (change.ended) throw new Error(`${change.name} is closed`);
  const assessors = assessorsOn(project).filter(({ kind }) => meta.kinds.includes(kind));
  const missing = notRecorded(root, meta);
  const waiting = assessors.filter(({ kind }) => missing.includes(kind));
  const answered = waiting.filter(({ kind }) => existsSync(answerFile(root, meta.name, kind)));
  if (missing.length > 0 && answered.length === 0) {
    throw new Error(
      `no answer is kept for this assessment: start ${waiting.map(({ agent }) => `honsha:${agent}`).join(" and ")} with the prompt that \`honsha assess\` prints and nothing more, and run this when the agent has ended`,
    );
  }
  for (const assessor of answered) writeReport(project, meta, assessor, today, log);
  const still = notRecorded(root, meta);
  if (still.length > 0) {
    return log(
      `The assessment waits for ${still.join(" and ")}. Where the agent is not running, start it with the line that \`honsha assess\` prints; once it has ended, run \`honsha assess record\` again.`,
    );
  }

  const short = meta.head.slice(0, 7);
  const { elsewhere } = keeperOf(project);
  const found = assessors.some(({ kind }) => foundIn(root, meta, kind) !== "no finding");
  const reports = assessors.map(({ report }) => report);
  change.commit(reports, `docs(assessment): assess ${short}`, {
    changed: assessors.map(
      ({ kind, report }) =>
        `\`${report}\`: the ${kind} assessment of commit ${short}, with ${foundIn(root, meta, kind)}.`,
    ),
    left: [found ? `What was found waits for the person: each correction is ${elsewhere}.` : "nothing"],
  });
  log(`committed ${reports.join(", ")}`);
  log("");
  for (const { kind, confidential } of assessors) {
    const because = confidential ? heldBecause(profile.public, meta.readers) : null;
    if (because === null) continue;
    log(
      `${opening(because)}, so what is committed of its ${kind} counts the findings and holds none. Read them in ${slashes(keptAt(root, meta.name, kind))}`,
    );
    log("and tell them to the person in the session alone: write of them in no committed file.");
  }
  for (const { kind, unsaid } of assessors) {
    const kept = keptAt(root, meta.name, kind);
    if (unsaid === undefined || saysNone(readFileSync(kept, "utf8"), unsaid)) continue;
    log(
      `The ${kind} assessor saw something of the security, and no commit holds it. Read it under "${unsaid}" in ${slashes(kept)}`,
    );
    log("and tell it to the person in the session alone: write of it in no committed file.");
  }
  log(`Next: ${change.next}.`);
  log("Tell the person what was found, from the gravest, what you would correct first, and what nothing read.");
  log(`Correct nothing here: each correction is ${elsewhere}, which the person decides.`);
}
