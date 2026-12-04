// `honsha review [--answers <file|->]`: builds the review pack for the open work item, runs the reviewers headless
// with a JSON verdict, counts the rounds and stamps the result to the committed content (design §9).
//
// Only a functional bug, an exploitable hole or a core violation blocks, and so does a blast-radius entry that
// no longer holds: the script decides that from the reviewers' answers. After BUDGET.reviewRounds full rounds for a
// work item, the stamp is ok and the open points go to the person in the PR. A full round lists the follow-ups of the
// one before it again, so that none is lost before the fix round answers them.
//
// After the last full round (one that passed, or the last allowed), the session fixes the findings on the item's own
// change and answers them in a file: one `<n>: fixed` or `<n>: <reason it is not applied>` line per finding, by its
// number in the round's report. `--answers` runs the one fix round: the reviewers see only the commits since, and
// judge each answer. A finding fixed, or whose reason holds, leaves the open points and follow-ups; one whose reason
// holds is listed as not applied. Later commits are carried over unreviewed.
//
// After the fix round, `--answers` takes only `<n>: fixed` lines, numbered as the last report lists the findings, once
// the fixes are committed: no reviewer runs, and each finding leaves the follow-ups for the open points, with the
// commits that hold the fix, as not reviewed. One not fixed stays a follow-up: no reviewer is left to judge a reason.
import { createReadStream } from "node:fs";
import { buffer } from "node:stream/consumers";
import { BUDGET } from "../lib/budgets.ts";
import { parseCommandArgs } from "../lib/command.ts";
import { CliError, errorMessage, EXIT } from "../lib/errors.ts";
import { isPublicRepo, originRepo, runGh, type GhRunner } from "../lib/gh.ts";
import { headCommit, mergeBase, repoRoot, stampKey } from "../lib/git.ts";
import { quoted } from "../lib/quoted.ts";
import {
  readStamp,
  readWorkItem,
  reviewDetail,
  stampIsCurrent,
  writeStamp,
  type ReviewDetail,
  type WorkItem,
} from "../lib/state.ts";
import { runDependencyCruiser, type GraphRunner } from "./review/graph.ts";
import { buildPack } from "./review/pack.ts";
import {
  askReviewer,
  BLOCKING_KINDS,
  runClaude,
  type AgentName,
  type ClaudeRunner,
  type Verdict,
} from "./review/reviewer.ts";

export const summary = "Reviews the committed change with fresh-context reviewers and stamps the verdict.";

export interface ReviewIO {
  claude: ClaudeRunner;
  /** Asks GitHub whether origin's repository is public. */
  gh: GhRunner;
  graph: GraphRunner;
  write: (text: string) => void;
}

type Verdicts = [AgentName, Verdict][];

/**
 * The fix round's input: the last full round, and the findings answered, by number, in order. After the fix round,
 * the fix round and the findings fixed since.
 */
type Fix = { last: ReviewDetail; answered: [number, string][] };
/**
 * A round to run: a full one from the merge base, or the fix round from the commit the last full round reviewed.
 * `kept`: the last full round's follow-ups, if any. A full round lists them again, so that the fix round answers them.
 */
type Round = { key: string; base: string; rounds: number; fix: Fix | undefined; kept: string[] };

const USAGE = "usage: honsha review [--answers <file>]   (- reads standard input)";
// One short line per finding is enough. The answers are read up to one byte past it, never whole: a longer file, or
// standard input that does not end, is refused at once.
const ANSWERS_BYTES = 64_000;
const ANSWER =
  "Fix the findings on this item's own change and commit; run `honsha verify`, then " +
  "`honsha review --answers <file>` with one `<n>: fixed` or " +
  "`<n>: <reason it is not applied>` line per finding fixed or not applied. " +
  "Leave only a finding whose fix would leave the item or needs the person's decision.";
const FIXED = "Record a finding fixed since with `honsha review --answers <file>`: one `<n>: fixed` line each.";

export async function run(args: string[]): Promise<number> {
  const file = parseCommandArgs({ args, options: { answers: { type: "string" } } }, USAGE).values.answers;
  const io: ReviewIO = {
    claude: runClaude,
    gh: runGh,
    graph: runDependencyCruiser,
    write: (text) => process.stdout.write(text),
  };
  const answers =
    file === undefined
      ? undefined
      : await buffer(createReadStream(file, { fd: file === "-" ? 0 : undefined, end: ANSWERS_BYTES })).catch(
          (error: unknown) => Promise.reject(new CliError(`cannot read ${file}: ${errorMessage(error)}`)),
        );
  if (answers !== undefined && answers.length > ANSWERS_BYTES)
    throw new CliError(`--answers holds more than ${ANSWERS_BYTES} bytes: one short line per finding is enough`);
  return review(process.cwd(), io, answers?.toString("utf8"));
}

/**
 * `answers`: the text of the answers file, for the fix round. Its caller bounds it: `run`, the only entry for outside
 * input, reads it no further than ANSWERS_BYTES.
 */
export async function review(cwd: string, io: ReviewIO, answers?: string): Promise<number> {
  const root = repoRoot(cwd);
  const item = readWorkItem(root);
  if (!item) throw new CliError("no open work item here: run `honsha start <repo>#<n>` first");
  const base = mergeBase(root);
  const key = stampKey(root, base);
  const previous = lastRound(root, `${item.repo}#${item.number}`);
  const fix = answers === undefined ? undefined : fixOf(previous, answers);
  if (previous?.key === key && fix === undefined) {
    if (previous.ok) {
      io.write("honsha review: this content is already reviewed.\n");
      return EXIT.ok;
    }
    // Reviewing the same content again would spend a round for the same answer.
    throw new CliError(
      `this content was reviewed and blocked: ` +
        `fix these points and commit first\n  - ${previous.detail.openPoints.join("\n  - ")}`,
    );
  }
  if (!stampIsCurrent(root, "verify")) throw new CliError("no passing `honsha verify` for this content: run it first");
  const rounds = (previous?.detail.rounds ?? 0) + (fix === undefined ? 1 : 0);
  // No round is left. After the fix round, answers record the findings fixed since.
  if (previous && (previous.detail.fixRound || (fix === undefined && rounds > BUDGET.reviewRounds)))
    return carryOver(root, key, fix ? lateFixes(fix, headCommit(root)) : previous.detail, io);
  return runRound(
    root,
    item,
    { key, base: fix?.last.head ?? base, rounds, fix, kept: previous?.detail.followUps ?? [] },
    io,
  );
}

/** The last round of this work item, if any. */
function lastRound(root: string, ref: string): { key: string; ok: boolean; detail: ReviewDetail } | undefined {
  const stamp = readStamp(root, "review");
  const detail = reviewDetail(stamp?.detail);
  return stamp && detail?.item === ref ? { ...stamp, detail } : undefined;
}

/** Runs a full round, or the fix round when `fix` is given, and stamps its result. */
async function runRound(
  root: string,
  item: WorkItem,
  { key, base, rounds, fix, kept }: Round,
  io: ReviewIO,
): Promise<number> {
  const repo = originRepo(root);
  const repository = { name: repo, public: await isPublicRepo(io.gh, repo) };
  const answered = fix
    ? fix.answered.map(
        ([n, answer]) => `Finding ${n}: ${pointsOf(fix.last)[n - 1] ?? "?"}\nThe author's answer: ${said(answer)}`,
      )
    : [];
  const pack = await buildPack(root, base, item, { repository, runGraph: io.graph, answered });
  const security = pack.sensitiveFiles.length > 0 || fix?.last.security === true;
  const reviewers: AgentName[] = security ? ["reviewer", "security-reviewer"] : ["reviewer"];
  const label = fix ? "the fix round" : `round ${rounds} of ${BUDGET.reviewRounds}`;
  const hidden =
    pack.invisible === 0 ? "" : `; ${pack.invisible} invisible characters removed from the pack, which says so`;
  io.write(`honsha review: ${label}, ${reviewers.join(" and ")}, ${pack.entries.length} entries${hidden}\n`);
  const verdicts: Verdicts = [];
  // In sequence, not in parallel: two Claude Code sessions at once weigh on the host's memory.
  for (const reviewer of reviewers) verdicts.push([reviewer, await askReviewer(reviewer, pack, root, io.claude)]);

  const blast = pack.entries.length - answered.length;
  const { blocking, followUps } = decide(verdicts, pack.entries.slice(0, blast));
  // A kept follow-up that this round reports again in the same words is listed once, under the new number.
  const carried = fix
    ? settle(fix, verdicts, blast)
    : { openPoints: [], followUps: kept.filter((point) => !followUps.includes(point)), notApplied: [] };
  const final = fix !== undefined || rounds >= BUDGET.reviewRounds;
  const ok = blocking.length === 0 || final;
  const detail: ReviewDetail = {
    item: `${item.repo}#${item.number}`,
    rounds,
    fixRound: fix !== undefined,
    head: headCommit(root),
    areas: [...new Set([...(fix?.last.areas ?? []), ...pack.areas])].toSorted(),
    stacks: [...new Set([...(fix?.last.stacks ?? []), ...pack.stacks])].toSorted(),
    security,
    openPoints: [...carried.openPoints, ...blocking],
    followUps: [...carried.followUps, ...followUps],
    notApplied: carried.notApplied,
    lateFixes: [],
  };
  writeStamp(root, { kind: "review", key, at: new Date().toISOString(), ok, detail });
  io.write(report(verdicts, pack.entries, detail, final));
  return ok ? EXIT.ok : EXIT.failed;
}

/**
 * The answers file, checked: one fix round per work item, after a full round that did not block, or after the last
 * full round allowed; after the fix round, only findings fixed since.
 */
function fixOf(previous: { ok: boolean; detail: ReviewDetail } | undefined, text: string): Fix {
  if (previous === undefined)
    throw new CliError("--answers answers the findings of a full round: run `honsha review` first");
  const last = previous.detail;
  if (!previous.ok)
    throw new CliError(
      `round ${last.rounds} blocked: fix its blocking points, commit, ` +
        `and run \`honsha review\` for round ${last.rounds + 1}`,
    );
  const count = pointsOf(last).length;
  const answered = new Map<number, string>();
  for (const line of text.split(/\r?\n/).filter((raw) => raw.trim() !== "")) {
    const [, number, answer] = /^(\d+): *(\S.*)$/.exec(line.trim()) ?? [];
    const n = Number(number);
    if (answer === undefined || n < 1 || n > count || answered.has(n)) {
      throw new CliError(
        `--answers takes one "<n>: fixed" or "<n>: <reason it is not applied>" line per finding, ` +
          `n from 1 to ${count}, each once, not: ${quoted(line)}`,
      );
    }
    // "Fixed." is the same answer as "fixed"; any other text is a reason.
    answered.set(n, /^fixed\.?$/i.test(answer) ? "fixed" : answer);
  }
  if (answered.size === 0) throw new CliError("--answers holds no answer");
  // After the fix round no reviewer is left to judge a reason.
  if (last.fixRound && [...answered.values()].some((answer) => answer !== "fixed"))
    throw new CliError('after the fix round only "<n>: fixed" lines: a finding not fixed stays a follow-up');
  return { last, answered: [...answered].toSorted(([a], [b]) => a - b) };
}

/** What blocks and what becomes a follow-up, by the rules of design §9, whatever the reviewers' own judgement. */
function decide(verdicts: Verdicts, entries: string[]): { blocking: string[]; followUps: string[] } {
  const blocking: string[] = [];
  const followUps: string[] = [];
  for (const [who, verdict] of verdicts) {
    let blocked = false;
    for (const finding of verdict.findings) {
      const where = finding.file === "" ? "" : ` ${finding.file}${finding.line > 0 ? `:${finding.line}` : ""}`;
      const blocks = finding.blocking && BLOCKING_KINDS.includes(finding.kind);
      (blocks ? blocking : followUps).push(
        `${who}: [${finding.kind}]${where} ${finding.summary} Recommendation: ${finding.recommendation}`,
      );
      blocked ||= blocks;
    }
    // An entry that no longer holds comes with a blocking finding that explains it; alone, it blocks by itself.
    for (const answer of verdict.entries) {
      const entry = entries[answer.entry - 1];
      if (!answer.holds && !blocked && entry !== undefined)
        blocking.push(`${who}: blast radius ${answer.entry} (${entry}) no longer holds: ${answer.why}`);
    }
  }
  return { blocking, followUps };
}

/**
 * The fix round's answers replace the carried points: a finding fixed, or whose reason holds for every reviewer,
 * leaves them; one whose reason holds is listed as not applied. `before` is the number of blast-radius entries.
 */
function settle(
  { last, answered }: Fix,
  verdicts: Verdicts,
  before: number,
): Pick<ReviewDetail, "openPoints" | "followUps" | "notApplied"> {
  const notApplied = [...last.notApplied];
  const carry = (point: string, n: number): string[] => {
    const i = answered.findIndex(([number]) => number === n);
    const answer = answered[i]?.[1];
    if (answer === undefined) return [point];
    const refused = verdicts.flatMap(([who, verdict]) =>
      verdict.entries.filter((e) => e.entry === before + i + 1 && !e.holds).map((e) => `${who}: ${e.why}`),
    );
    if (refused.length > 0) return [`${point} The author's answer: ${said(answer)} Fix round: ${refused.join(" ")}`];
    if (answer !== "fixed") notApplied.push(`${point} Not applied: ${answer}`);
    return [];
  };
  const openPoints = last.openPoints.flatMap((point, i) => carry(point, i + 1));
  const followUps = last.followUps.flatMap((point, i) => carry(point, last.openPoints.length + i + 1));
  return { openPoints, followUps, notApplied };
}

/**
 * After the fix round no reviewer runs: each finding the session fixed since leaves the open points and follow-ups,
 * and goes to the person as not reviewed, with the commits that hold the fix: those after the fix round's, up to
 * `head`, where the session records it. Which of them made the fix is the session's claim, which no script checks.
 */
function lateFixes({ last, answered }: Fix, head: string): ReviewDetail {
  if (head === last.head) throw new CliError("no commit since the fix round: commit the fixes first");
  const range = `${last.head.slice(0, 12)}..${head.slice(0, 12)}`;
  const fixed = answered.map(([n]) => `Fixed in ${range}, not reviewed: ${pointsOf(last)[n - 1] ?? "?"}`);
  return { ...last, ...settle({ last, answered }, [], 0), lateFixes: [...last.lateFixes, ...fixed] };
}

/**
 * No round is left (the limit of full rounds was reached, or the fix round ran) and the content changed since the
 * last round: no reviewer runs again. The stamp covers the new content with the last round's points, less the
 * findings fixed since the fix round (`lateFixes`); `pr` lists the commits after the reviewed one as not reviewed.
 */
function carryOver(root: string, key: string, last: ReviewDetail, io: ReviewIO): number {
  writeStamp(root, { kind: "review", key, at: new Date().toISOString(), ok: true, detail: last });
  const why = last.fixRound ? "the fix round ran" : `the limit of ${BUDGET.reviewRounds} full rounds was reached`;
  const lines = [
    `honsha review: the commits after ${last.head.slice(0, 12)} are not reviewed: ${why}.`,
    ...findings(last),
    ...list("Fixed after the fix round", last.lateFixes),
  ];
  io.write([...lines, ...(pointsOf(last).length > 0 ? [last.fixRound ? FIXED : ANSWER] : []), ""].join("\n"));
  return EXIT.ok;
}

/** What the round found, and what happens next. */
function report(verdicts: Verdicts, entries: string[], detail: ReviewDetail, final: boolean): string {
  const answers = verdicts.flatMap(([who, verdict]) =>
    verdict.entries
      .toSorted((a, b) => a.entry - b.entry)
      .map(
        (answer) =>
          `${who} on ${answer.entry}. ${entries[answer.entry - 1] ?? "?"}\n    ` +
          `${answer.holds ? "holds" : "DOES NOT HOLD"}: ${answer.why}`,
      ),
  );
  const count = detail.openPoints.length;
  const open = count === 0 ? "" : `; its ${count} blocking points go to the person in the PR`;
  const next = pointsOf(detail).length > 0 ? ` ${detail.fixRound ? FIXED : ANSWER}` : "";
  const end = detail.fixRound
    ? `the fix round, the last one: stamped${open}.${next}`
    : !final && count > 0
      ? `block: fix the ${count} blocking points and the other findings on this item's own change, commit, ` +
        `run \`honsha verify\` and \`honsha review\` again.`
      : `${final ? "the last full round" : "pass"}: stamped${open}.${next}`;
  const lines = [...list("Entries", answers), ...findings(detail), ...list("Not applied", detail.notApplied)];
  return [...lines, `honsha review: ${end}`, ""].join("\n");
}

/** The open points and follow-ups, numbered as the answers file names them. */
function findings(detail: ReviewDetail): string[] {
  return [
    ...list("Blocking", detail.openPoints, 1),
    ...list("Follow-ups", detail.followUps, detail.openPoints.length + 1),
  ];
}

function pointsOf(detail: ReviewDetail): string[] {
  return [...detail.openPoints, ...detail.followUps];
}

function said(answer: string): string {
  return answer === "fixed" ? "fixed." : `not applied: ${answer}`;
}

/** A titled list, bulleted, or numbered from `from`. */
function list(title: string, items: string[], from?: number): string[] {
  return items.length === 0
    ? []
    : [`${title}:`, ...items.map((item, i) => `  ${from === undefined ? "-" : `${from + i}.`} ${item}`)];
}
