// `honsha review`: builds the review pack for the open work item, runs the reviewers headless with a JSON
// verdict, counts the rounds and stamps the result to the committed content (design §9).
//
// Only a functional bug, an exploitable hole or a core violation blocks, and so does a blast-radius entry that
// no longer holds: the script decides that from the reviewers' answers. After BUDGET.reviewRounds rounds for a
// work item, the stamp is ok and the open points go to the person in the PR.
import { BUDGET } from "../lib/budgets.ts";
import { CliError, EXIT, usageError } from "../lib/errors.ts";
import { isPublicRepo, originRepo, runGh, type GhRunner } from "../lib/gh.ts";
import { mergeBase, repoRoot, stampKey } from "../lib/git.ts";
import { readStamp, readWorkItem, reviewDetail, writeStamp, type ReviewDetail } from "../lib/state.ts";
import { runDependencyCruiser, type GraphRunner } from "./review/graph.ts";
import { buildPack } from "./review/pack.ts";
import { askReviewer, BLOCKING_KINDS, runClaude, type AgentName, type ClaudeRunner, type Verdict } from "./review/reviewer.ts";

export const summary = "Reviews the committed change with fresh-context reviewers and stamps the verdict.";

export interface ReviewIO {
  claude: ClaudeRunner;
  /** Asks GitHub whether origin's repository is public. */
  gh: GhRunner;
  graph: GraphRunner;
  write: (text: string) => void;
}

type Verdicts = [AgentName, Verdict][];

export async function run(args: string[]): Promise<number> {
  if (args.length > 0) throw usageError(`unexpected arguments: ${args.join(" ")}\nusage: honsha review`);
  return review(process.cwd(), { claude: runClaude, gh: runGh, graph: runDependencyCruiser, write: (text) => process.stdout.write(text) });
}

export async function review(cwd: string, io: ReviewIO): Promise<number> {
  const root = repoRoot(cwd);
  const item = readWorkItem(root);
  if (!item) throw new CliError("no open work item here: run `honsha start <repo>#<n>` first");
  const ref = `${item.repo}#${item.number}`;
  const base = mergeBase(root);
  const key = stampKey(root, base);
  const stamp = readStamp(root, "review");
  const last = reviewDetail(stamp?.detail);
  // The last round of this work item, if any.
  const previous = stamp && last?.item === ref ? { ...stamp, detail: last } : undefined;
  if (previous?.key === key) {
    if (previous.ok) {
      io.write("honsha review: this content is already reviewed.\n");
      return EXIT.ok;
    }
    // Reviewing the same content again would spend a round for the same answer.
    throw new CliError(`this content was reviewed and blocked: fix these points and commit first\n  - ${previous.detail.openPoints.join("\n  - ")}`);
  }
  const verify = readStamp(root, "verify");
  if (!verify?.ok || verify.key !== key) throw new CliError("no passing `honsha verify` for this content: run it first");
  const rounds = (previous?.detail.rounds ?? 0) + 1;
  if (previous && rounds > BUDGET.reviewRounds) return carryOver(root, key, previous.detail, io);

  const repo = originRepo(root);
  const pack = await buildPack(root, base, item, { repository: { name: repo, public: await isPublicRepo(io.gh, repo) }, runGraph: io.graph });
  const reviewers: AgentName[] = pack.sensitiveFiles.length > 0 ? ["reviewer", "security-reviewer"] : ["reviewer"];
  io.write(`honsha review: round ${rounds} of ${BUDGET.reviewRounds}, ${reviewers.join(" and ")}, ${pack.entries.length} blast-radius entries\n`);
  const verdicts: Verdicts = [];
  // In sequence, not in parallel: two Claude Code sessions at once weigh on the host's memory.
  for (const reviewer of reviewers) verdicts.push([reviewer, await askReviewer(reviewer, pack, root, io.claude)]);

  const { blocking, followUps } = decide(verdicts, pack.entries);
  const final = rounds >= BUDGET.reviewRounds;
  const ok = blocking.length === 0 || final;
  const detail: ReviewDetail = {
    item: ref,
    rounds,
    areas: pack.areas,
    stacks: pack.stacks,
    security: reviewers.includes("security-reviewer"),
    openPoints: blocking,
    followUps,
  };
  writeStamp(root, { kind: "review", key, at: new Date().toISOString(), ok, detail });
  io.write(report(verdicts, pack.entries, detail, final));
  return ok ? EXIT.ok : EXIT.failed;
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
      (blocks ? blocking : followUps).push(`${who}: [${finding.kind}]${where} ${finding.summary} Recommendation: ${finding.recommendation}`);
      blocked ||= blocks;
    }
    // An entry that no longer holds comes with a blocking finding that explains it; alone, it blocks by itself.
    for (const answer of verdict.blastRadius) {
      if (!answer.holds && !blocked) blocking.push(`${who}: blast radius ${answer.entry} (${entries[answer.entry - 1] ?? "?"}) no longer holds: ${answer.why}`);
    }
  }
  return { blocking, followUps };
}

/**
 * The round limit is reached and the content changed since the last round: no reviewer runs again. The stamp
 * covers the new content with the last open points, and says that the latest commits were not reviewed.
 */
function carryOver(root: string, key: string, last: ReviewDetail, io: ReviewIO): number {
  const note = `The commits after review round ${last.rounds} were not reviewed: the limit of ${BUDGET.reviewRounds} rounds was reached.`;
  const openPoints = [...last.openPoints.filter((point) => point !== note), note];
  writeStamp(root, { kind: "review", key, at: new Date().toISOString(), ok: true, detail: { ...last, openPoints } });
  io.write([`honsha review: ${note}`, ...bullets("Open points for the PR", openPoints), ""].join("\n"));
  return EXIT.ok;
}

/** What the round found, and what happens next. */
function report(verdicts: Verdicts, entries: string[], detail: ReviewDetail, final: boolean): string {
  const answers = verdicts.flatMap(([who, verdict]) =>
    verdict.blastRadius
      .toSorted((a, b) => a.entry - b.entry)
      .map((answer) => `${who} on ${answer.entry}. ${entries[answer.entry - 1] ?? "?"}\n    ${answer.holds ? "holds" : "DOES NOT HOLD"}: ${answer.why}`),
  );
  const count = detail.openPoints.length;
  const end =
    count === 0
      ? "pass: stamped."
      : final
        ? `the last round still has ${count} blocking points: stamped, and they go to the person in the PR with their recommendations.`
        : `block: fix the ${count} blocking points, commit, run \`honsha verify\` and \`honsha review\` again.`;
  const lines = [...bullets("Blast radius", answers), ...bullets("Blocking", detail.openPoints), ...bullets("Follow-ups", detail.followUps)];
  return [...lines, `honsha review: ${end}`, ""].join("\n");
}

function bullets(title: string, items: string[]): string[] {
  return items.length === 0 ? [] : [`${title}:`, ...items.map((item) => `  - ${item}`)];
}
