// `honsha pr --body-file <file|->`: pushes the work item's branch and opens or updates its PR (design §4, §7
// step 6, §14).
//
// It refuses unless `verify` and `review` both stamped the committed content as it is now, which needs a clean
// working tree: write the body file outside the worktree, or pass it on standard input with `-`. The file holds
// the narrative (pr/body.ts); the rest of the body comes from the stamps and the diff. A change to what CI runs or
// checks (`.github/`, honsha.json, and in the kit its rule sets), a change to what every session is told or allowed
// (the decision log, CLAUDE.md, AGENTS.md, `.claude/`, and in the kit every file that reaches or binds sessions), a PR
// above BUDGET.prFlagLines changed lines and one that grows the kit's code past its quota are flagged at the top of
// the body. Before pushing to a public repository it scans the change, the branch name, the title and the body for
// personal names (lib/names.ts), and refuses on a hit or without a list. A PR it opens requests the person's review,
// and so does an update unless they approved the commit it pushes (pr/publish.ts).
import { readFileSync } from "node:fs";
import { BUDGET } from "../lib/budgets.ts";
import { parseCommandArgs } from "../lib/command.ts";
import { CliError, EXIT, usageError } from "../lib/errors.ts";
import { runOk } from "../lib/exec.ts";
import { isPublicRepo, originRepo, realIO, type GitHubIO } from "../lib/gh.ts";
import {
  changedFiles,
  changedLineCount,
  currentBranch,
  defaultBranch,
  diffText,
  headCommit,
  mergeBase,
  repoRoot,
} from "../lib/git.ts";
import { matchAny } from "../lib/glob.ts";
import { visibleLines } from "../lib/invisible.ts";
import { hostNames, scanChange, withoutRepo } from "../lib/names.ts";
import { hostDir } from "../lib/paths.ts";
import { quoted } from "../lib/quoted.ts";
import {
  readStamp,
  readWorkItem,
  reviewDetail,
  stampIsCurrent,
  verifyDetail,
  type ReviewDetail,
} from "../lib/state.ts";
import { isKit } from "./kit-check.ts";
import { checkCode, isCodeLine, isKitCode, kitFiles } from "./kit-check/checks.ts";
import { composeBody, readNarrative } from "./pr/body.ts";
import { publish, push, targetOf } from "./pr/publish.ts";
import { parseDiff } from "./review/contracts.ts";

export const summary = "Pushes the work item's branch and opens or updates its PR, after a current verify and review.";

/** What sets what CI runs: its workflows and the verify commands of honsha.json. */
const CI = ["/.github/**", "/honsha.json"];
/** In the kit, also the rule sets that `verify` applies to every project, on the host and in CI. */
const KIT_CI = [...CI, "/rulesets/**"];
/** The decision log that `context` gives every session, the instruction files agents load, Claude Code's settings. */
const SESSION_INSTRUCTIONS = ["/docs/decisions.md", "CLAUDE.md", "AGENTS.md", "/.claude/**"];
/**
 * In the kit, every file that reaches or binds the sessions of every repository: the standards (core, areas, stacks,
 * hosts, the area map), the skills, the agents, the hooks, the plugin's manifests, which say what loads, and the
 * rules `context` writes into every host's user settings. A project's own `standards/` reaches no session.
 */
const KIT_INSTRUCTIONS = [
  ...SESSION_INSTRUCTIONS,
  "/standards/**",
  "/skills/**",
  "/agents/**",
  "/hooks/**",
  "/.claude-plugin/**",
  "/src/commands/host/permissions.ts",
];

const USAGE = "usage: honsha pr --body-file <file>   (- reads standard input)";

export async function run(args: string[]): Promise<number> {
  const file = parseCommandArgs({ args, options: { "body-file": { type: "string" } } }, USAGE).values["body-file"];
  if (file === undefined) throw usageError(`--body-file is required\n${USAGE}`);
  let bodyText: string;
  try {
    bodyText = readFileSync(file === "-" ? 0 : file, "utf8");
  } catch (error) {
    throw new CliError(`cannot read ${quoted(file)}: ${quoted(error)}`);
  }
  return pr(process.cwd(), bodyText, realIO);
}

/** `namesDir`: the host folder that holds names.txt. */
export async function pr(cwd: string, bodyText: string, io: GitHubIO, namesDir: string = hostDir()): Promise<number> {
  const root = repoRoot(cwd);
  const item = readWorkItem(root);
  if (!item) throw new CliError("no open work item here: run `honsha start <repo>#<n>` first");
  const branch = currentBranch(root);
  const main = defaultBranch(root);
  if (branch === undefined || branch === main)
    throw new CliError(
      `a PR comes from the work item's branch ${item.branch}, not from ${branch ?? "a detached HEAD"}`,
    );
  if (branch !== item.branch) throw new CliError(`the work item is on ${item.branch}, but ${branch} is checked out`);
  const status = runOk("git", ["status", "--porcelain=v1", "--untracked-files=normal"], { cwd: root });
  if (status.trim() !== "")
    throw new CliError(
      "the working tree has uncommitted changes (a PR body file belongs outside it):\n" +
        visibleLines(status.trimEnd()),
    );
  for (const kind of ["verify", "review"] as const) {
    if (!stampIsCurrent(root, kind))
      throw new CliError(`no passing honsha ${kind} for the committed content as it is now: run it first`);
  }

  const narrative = readNarrative(bodyText);
  const repo = originRepo(root);
  const review = reviewDetail(readStamp(root, "review")?.detail);
  if (!review) throw new CliError("the review stamp lacks its detail: run honsha review again");
  const base = mergeBase(root);
  const flags = flagsFor(root, base);
  const body = composeBody({
    item,
    closes: item.repo.toLowerCase() === repo.toLowerCase(),
    flags,
    narrative,
    verified: verifiedLines(root, review),
    checklists: `Areas: ${listOrNone(review.areas)}. Stacks: ${listOrNone(review.stacks)}.`,
    openPoints: [...review.findings, ...review.decisions, ...unreviewed(root, review)],
  });

  if (await isPublicRepo(io.gh, repo)) {
    const names = withoutRepo(await hostNames(io.gh, namesDir), repo);
    const { hits } = scanChange(root, base, names, [
      ["branch", branch],
      ["PR title", item.title],
      ["PR body", body],
    ]);
    if (hits.length > 0) {
      throw new CliError(
        `${repo} is public, and ${hits.length} places hold a personal name ` +
          `(not printed here):\n  ${hits.join("\n  ")}\n` +
          "Remove each one: a hit in a commit stays in the branch's history until the commits not yet pushed " +
          "are rewritten; one in a pushed commit is public, so stop and tell the person (README, The names check). " +
          "Then run honsha verify and honsha review again. " +
          "A hit that is a common word, because a repository is named like one, " +
          "is the person's to drop with a `!word` line in names.txt.",
      );
    }
  }

  const target = await targetOf(io.gh, repo, branch, headCommit(root));
  push(root, branch);
  const published = await publish(io.gh, { repo, branch, base: main, title: item.title, body }, target);
  io.write(`honsha pr: ${published.action} ${published.url}\n${flags.map((flag) => `  flagged: ${flag}\n`).join("")}`);
  return EXIT.ok;
}

/**
 * What the person must look at first: changes to what CI runs or checks, changes to what every session in the
 * repository is told or allowed, a PR too large to review well, and the kit's code grown past its quota, where
 * `kit-check` only warns.
 */
function flagsFor(root: string, base: string): string[] {
  const flags: string[] = [];
  const touched = [...new Set(changedFiles(root, base).flatMap((file) => [file.path, file.oldPath ?? file.path]))];
  const listed = (files: string[]): string => files.map((file) => `\`${file}\``).join(", ");
  const kit = isKit(root);
  const ci = touched.filter((file) => matchAny(file, kit ? KIT_CI : CI));
  if (ci.length > 0) flags.push(`Changes to what CI runs or checks: ${listed(ci)}.`);
  const told = touched.filter((file) => matchAny(file, kit ? KIT_INSTRUCTIONS : SESSION_INSTRUCTIONS));
  if (told.length > 0)
    flags.push(`Changes to what every session in this repository is told or allowed: ${listed(told)}.`);
  const lines = changedLineCount(root, base);
  if (lines > BUDGET.prFlagLines) flags.push(`${lines} changed lines, above the limit of ${BUDGET.prFlagLines}.`);
  const [size] = kit ? checkCode(root, kitFiles(root)) : [];
  if (size?.status !== "warn") return flags;
  const grown = parseDiff(diffText(root, base))
    .filter((file) => isKitCode(file.path))
    .reduce((sum, file) => sum + file.added.filter(isCodeLine).length - file.removed.filter(isCodeLine).length, 0);
  if (grown > 0) flags.push(`The kit's code grows by ${grown} lines, past its quota: ${size.summary}.`);
  return flags;
}

/** "How it was verified": the steps of the verify stamp and the review's rounds. */
function verifiedLines(root: string, review: ReviewDetail): string[] {
  const steps = verifyDetail(readStamp(root, "verify")?.detail)?.steps ?? [];
  if (steps.length === 0) throw new CliError("the verify stamp lists no steps: run honsha verify again");
  return [
    `\`honsha verify\` and \`honsha review\` passed on ${headCommit(root).slice(0, 12)}.`,
    ...steps.map((step) => `${step.name}: ${step.ok ? "" : "FAILED, "}${step.summary}`),
    `review: ${review.rounds} round${review.rounds === 1 ? "" : "s"}, ` +
      `${review.security ? "reviewer and security reviewer" : "reviewer"}.`,
  ];
}

/** The commits after the one the last review round saw: the round limit carried them over, unreviewed. */
function unreviewed(root: string, review: ReviewDetail): string[] {
  const head = headCommit(root);
  if (head === review.head) return [];
  const range = `${review.head.slice(0, 12)}..${head.slice(0, 12)}`;
  return [`The commits ${range} were not reviewed: round ${review.rounds} was the last.`];
}

function listOrNone(items: string[]): string {
  return items.length > 0 ? items.join(", ") : "none";
}
