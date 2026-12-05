// `honsha review`: builds the review pack for the open work item, runs the reviewers headless with a JSON verdict,
// counts the rounds and stamps the result to the committed content (design §9).
//
// Every round reviews the whole change, and passes when it finds nothing but points for the person (kind `decision`).
// Otherwise the session fixes each finding, or answers one it holds wrong, or one that needs the person's decision, in
// a commit message, and runs the next round. From the second round on, the pack lists the points of the round before,
// with the commits since, and the reviewers judge each: a point not settled stays where it was. A round that blocked
// the content is not run again on the same commit unless the item's issue changed. After
// BUDGET.reviewRounds rounds the stamp is ok, and what is left goes to the person in the PR; later commits are carried
// over unreviewed.
import { BUDGET } from "../lib/budgets.ts";
import { parseCommandArgs } from "../lib/command.ts";
import { CliError, EXIT } from "../lib/errors.ts";
import { isPublicRepo, originRepo, runGh, type GhRunner } from "../lib/gh.ts";
import { headCommit, mergeBase, repoRoot, stampKey } from "../lib/git.ts";
import {
  issueDigest,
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
import { askReviewer, runClaude, type AgentName, type ClaudeRunner, type Verdict } from "./review/reviewer.ts";

export const summary = "Reviews the committed change with fresh-context reviewers and stamps the verdict.";

export interface ReviewIO {
  claude: ClaudeRunner;
  /** Asks GitHub whether origin's repository is public. */
  gh: GhRunner;
  graph: GraphRunner;
  write: (text: string) => void;
}

type Verdicts = [AgentName, Verdict][];

/** A round to run: the key and base of the content it reviews, and the round before, if any. */
type Round = { key: string; base: string; last: ReviewDetail | undefined };

const NEXT =
  "fix each finding on this item's own change, or answer one you hold wrong, or one that needs the person's " +
  "decision, in a commit message as `Finding <n>: <reason>`; then run `honsha verify` and `honsha review`: " +
  "the next round judges each.";

export async function run(args: string[]): Promise<number> {
  parseCommandArgs({ args, options: {} }, "usage: honsha review");
  return review(process.cwd(), {
    claude: runClaude,
    gh: runGh,
    graph: runDependencyCruiser,
    write: (text) => process.stdout.write(text),
  });
}

export async function review(cwd: string, io: ReviewIO): Promise<number> {
  const root = repoRoot(cwd);
  const item = readWorkItem(root);
  if (!item) throw new CliError("no open work item here: run `honsha start <repo>#<n>` first");
  const base = mergeBase(root);
  const key = stampKey(root, base);
  const last = lastRound(root, `${item.repo}#${item.number}`);
  if (last?.ok && last.key === key) {
    io.write("honsha review: this content is already reviewed.\n");
    return EXIT.ok;
  }
  // A commit that only answers findings keeps the content as it was, so the commit decides: a new round judges it.
  // So does the issue, which `start` reads again: the person may have narrowed the item since the round.
  if (last && !last.ok && last.detail.head === headCommit(root) && last.detail.issue === issueDigest(item))
    throw new CliError(`round ${last.detail.rounds} reviewed this commit: ${NEXT}\n${points(last.detail).join("\n")}`);
  if (!stampIsCurrent(root, "verify")) throw new CliError("no passing `honsha verify` for this content: run it first");
  if (last && last.detail.rounds >= BUDGET.reviewRounds) return carryOver(root, key, last.detail, io);
  return runRound(root, item, { key, base, last: last?.detail }, io);
}

/** The last round of this work item, if any. */
function lastRound(root: string, ref: string): { key: string; ok: boolean; detail: ReviewDetail } | undefined {
  const stamp = readStamp(root, "review");
  const detail = reviewDetail(stamp?.detail);
  return stamp && detail?.item === ref ? { ...stamp, detail } : undefined;
}

/** Runs a round over the whole change and stamps its result. */
async function runRound(root: string, item: WorkItem, { key, base, last }: Round, io: ReviewIO): Promise<number> {
  const rounds = (last?.rounds ?? 0) + 1;
  const earlier = last ? [...last.findings, ...last.decisions] : [];
  const repo = originRepo(root);
  const pack = await buildPack(root, base, item, {
    repository: { name: repo, public: await isPublicRepo(io.gh, repo) },
    runGraph: io.graph,
    earlier: last && earlier.length > 0 ? { round: last.rounds, head: last.head, points: earlier } : undefined,
  });
  // The security reviewer judges again the points of a round it ran, also once the sensitive files left the change.
  const security = pack.sensitiveFiles.length > 0 || (last?.security === true && earlier.length > 0);
  const reviewers: AgentName[] = security ? ["reviewer", "security-reviewer"] : ["reviewer"];
  const hidden =
    pack.invisible === 0
      ? ""
      : `; ${pack.invisible} control or invisible characters removed from the pack, which says so`;
  io.write(
    `honsha review: round ${rounds} of ${BUDGET.reviewRounds}, ${reviewers.join(" and ")}, ` +
      `${pack.entries.length} entries${hidden}\n`,
  );
  const verdicts: Verdicts = [];
  // In sequence, not in parallel: two Claude Code sessions at once weigh on the host's memory.
  for (const reviewer of reviewers) verdicts.push([reviewer, await askReviewer(reviewer, pack, root, io.claude)]);

  const detail: ReviewDetail = {
    item: `${item.repo}#${item.number}`,
    rounds,
    head: headCommit(root),
    issue: issueDigest(item),
    areas: pack.areas,
    stacks: pack.stacks,
    security,
    ...decide(verdicts, pack.entries, last),
  };
  const ok = detail.findings.length === 0 || rounds >= BUDGET.reviewRounds;
  writeStamp(root, { kind: "review", key, at: new Date().toISOString(), ok, detail });
  io.write(report(verdicts, pack.entries, detail, ok));
  return ok ? EXIT.ok : EXIT.failed;
}

/**
 * The round's points, whatever the reviewers' own judgement: their findings, a blast-radius entry that no longer
 * holds, and each point of the round before that a reviewer finds not settled, which stays where it was.
 */
function decide(
  verdicts: Verdicts,
  entries: string[],
  last: ReviewDetail | undefined,
): Pick<ReviewDetail, "findings" | "decisions"> {
  const before = { findings: last?.findings ?? [], decisions: last?.decisions ?? [] };
  const blast = entries.length - before.findings.length - before.decisions.length;
  const open = new Set<number>();
  const findings: string[] = [];
  const decisions: string[] = [];
  for (const [who, verdict] of verdicts) {
    for (const found of verdict.findings) {
      const where = found.file === "" ? "" : ` ${found.file}${found.line > 0 ? `:${found.line}` : ""}`;
      const point = `${who}: [${found.kind}]${where} ${found.summary} Recommendation: ${found.recommendation}`;
      (found.kind === "decision" ? decisions : findings).push(point);
    }
    // An entry that no longer holds comes with a finding that explains it; alone, it is a finding by itself.
    const explained = verdict.findings.some(({ kind }) => kind !== "decision");
    for (const answer of verdict.entries.filter(({ holds }) => !holds)) {
      if (answer.entry > blast) open.add(answer.entry - blast - 1);
      else if (!explained)
        findings.push(
          `${who}: blast radius ${answer.entry} (${entries[answer.entry - 1] ?? "?"}) no longer holds: ${answer.why}`,
        );
    }
  }
  const stay = (kept: string[], from: number): string[] => kept.filter((_, i) => open.has(from + i));
  return {
    findings: [...new Set([...stay(before.findings, 0), ...findings])],
    decisions: [...new Set([...stay(before.decisions, before.findings.length), ...decisions])],
  };
}

/**
 * The last round allowed ran, and the content changed since: no reviewer runs again. The stamp covers the new content
 * with that round's points; `pr` lists the commits after the reviewed one as not reviewed.
 */
function carryOver(root: string, key: string, last: ReviewDetail, io: ReviewIO): number {
  writeStamp(root, { kind: "review", key, at: new Date().toISOString(), ok: true, detail: last });
  const head = `the commits after ${last.head.slice(0, 12)} are not reviewed: round ${last.rounds} was the last.`;
  io.write([`honsha review: ${head}`, ...points(last), ""].join("\n"));
  return EXIT.ok;
}

/** What the round found, and what happens next. */
function report(verdicts: Verdicts, entries: string[], detail: ReviewDetail, ok: boolean): string {
  const answers = verdicts.flatMap(([who, verdict]) =>
    verdict.entries
      .toSorted((a, b) => a.entry - b.entry)
      .map(
        (answer) =>
          `${who} on ${answer.entry}. ${entries[answer.entry - 1] ?? "?"}\n    ` +
          `${answer.holds ? "holds" : "DOES NOT HOLD"}: ${answer.why}`,
      ),
  );
  const count = detail.findings.length;
  const person = detail.decisions.length === 0 ? "" : `; the points for the person go to them in the PR`;
  const end =
    count === 0
      ? `pass: stamped${person}.`
      : ok
        ? `round ${detail.rounds}, the last: stamped; what is left goes to the person in the PR.`
        : `${count} findings: ${NEXT}`;
  return [...list("Entries", answers), ...points(detail), `honsha review: ${end}`, ""].join("\n");
}

/** The findings, then the points for the person, numbered as the next round's pack and the answers name them. */
function points(detail: ReviewDetail): string[] {
  return [
    ...list("Findings", detail.findings, 1),
    ...list("For the person", detail.decisions, detail.findings.length + 1),
  ];
}

/** A titled list, bulleted, or numbered from `from`. */
function list(title: string, items: string[], from?: number): string[] {
  return items.length === 0
    ? []
    : [`${title}:`, ...items.map((item, i) => `  ${from === undefined ? "-" : `${from + i}.`} ${item}`)];
}
