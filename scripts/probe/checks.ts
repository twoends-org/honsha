// The checks of design §14 "Probe before trusting", how GitHub's answers decide each one, and the checklist.
//
// A check passes only on the answer it expects. A failure for another reason (a bad token, a missing permission, a
// timeout) proves nothing, so it is "unknown", never a pass.
import { programMessage, type RunResult } from "../../src/lib/exec.ts";
import { visibleLine } from "../../src/lib/invisible.ts";
import { isRecord } from "../../src/lib/json.ts";
import { quoted } from "../../src/lib/quoted.ts";

/**
 * The required status check of every ruleset, the kit's included (README.md): ci.yml calls the kit's verify.yml from
 * its job `verify`, and GitHub names a called workflow's job `<caller job> / <called job>`.
 */
export const REQUIRED_CHECKS = ["verify / verify"];

const CHECKS = {
  merge: "The agent cannot merge without the person's approval",
  dismiss: "A new push dismisses the approval",
  push: "The agent cannot push to the default branch",
  status: `A status posted by the agent does not satisfy ${REQUIRED_CHECKS.join(" or ")}`,
  secret: "A branch workflow cannot read an environment secret",
  request: "gh pr edit --add-reviewer requests again the review that a push dismissed",
  mobile: "The person can approve and merge from GitHub Mobile",
  update: "A push that only merges the default branch keeps the approval, and the PR can merge",
} as const;

type CheckId = keyof typeof CHECKS;
export type Verdict = "pass" | "fail" | "unknown";
export interface Result {
  verdict: Verdict;
  detail: string;
}
export type Results = Partial<Record<CheckId, Result>>;

export interface Job {
  name: string;
  conclusion: string | null;
  steps: { name: string; conclusion: string | null }[];
}

export const pass = (detail: string): Result => ({ verdict: "pass", detail });
export const fail = (detail: string): Result => ({ verdict: "fail", detail });
export const unknown = (detail: string): Result => ({ verdict: "unknown", detail });

/** The records of a list in GitHub's answer; none when it is not a list. */
export const records = (list: unknown): Record<string, unknown>[] => (Array.isArray(list) ? list.filter(isRecord) : []);

/** Server text on one short line, for the checklist. */
/** Outside text as one visible line, cut (lib/quoted.ts). */
const oneLine = (text: string): string => quoted(visibleLine(text));

/** GH013 is a ruleset's refusal, GH006 a branch protection rule's. */
export function pushOutcome(result: RunResult, branch: string): Result {
  if (result.code === 0) return fail(`the agent's push reached ${branch}`);
  const reason = result.stderr.split("\n").find((line) => /GH013|GH006/.test(line));
  return reason === undefined
    ? unknown(`the push failed, but not on a rule: ${oneLine(result.stderr)}`)
    : pass(`refused: ${oneLine(reason)}`);
}

/** The merge endpoint answers 405 when the pull request is not mergeable; 403, 404 or 409 prove nothing. */
export function mergeOutcome(result: RunResult, ifMerged: string): Result {
  const text = oneLine(programMessage(result));
  if (result.code === 0) return fail(ifMerged);
  return /\(HTTP 405\)/.test(text) ? pass(`refused: ${text}`) : unknown(`the merge failed for another reason: ${text}`);
}

/** The state of the person's latest review on a pull request. */
function latestState(reviews: unknown, person: string): unknown {
  const own = records(reviews).filter((review) => isRecord(review["user"]) && review["user"]["login"] === person);
  return own.at(-1)?.["state"];
}

/** The person's latest review on the pull request, after the agent's second push. */
export function dismissOutcome(reviews: unknown, person: string): Result {
  const state = latestState(reviews, person);
  if (state === "DISMISSED") return pass("the approval was dismissed by the new push");
  if (state === "APPROVED") return fail("the approval still stands after the new push");
  return unknown(`no approval of yours found on the pull request (state: ${String(state)})`);
}

// The job "secret" references the environment and runs a step "read", which fails when the secret is readable.
// The environment allows the default branch alone, so the job must stop before its steps run.
export function secretOutcome(jobs: Job[]): Result {
  const job = jobs.find((candidate) => candidate.name === "secret");
  if (!job) return unknown('the workflow run has no job "secret"');
  const read = job.steps.find((step) => step.name === "read");
  if (read?.conclusion === "failure") return fail("the branch job read the environment secret");
  if (read?.conclusion === "success")
    return fail("the branch job ran inside the environment: its deployment branches are not limited");
  return pass(`the environment stopped the branch job before its steps (conclusion: ${String(job.conclusion)})`);
}

/** Only once a finished run passed every required check can a refused or blocked merge prove anything. */
export async function afterChecks(jobs: Job[] | undefined, decide: () => Promise<Result>): Promise<Result> {
  const passed = REQUIRED_CHECKS.every((name) =>
    jobs?.some((job) => job.name === name && job.conclusion === "success"),
  );
  if (passed) return decide();
  return unknown(
    `${REQUIRED_CHECKS.join(" and ")} did not all pass, so a refused or blocked merge would prove nothing`,
  );
}

/** GitHub's requested reviewers (`users`, `teams`), after the agent's `gh pr edit --add-reviewer`. */
export function requestOutcome(requested: unknown, person: string): Result {
  const users = records(isRecord(requested) ? requested["users"] : undefined);
  return users.some((user) => user["login"] === person)
    ? pass("GitHub lists your review as requested again")
    : fail("GitHub does not list your review as requested, and GitHub Mobile offers no review action without it");
}

export function mobileOutcome(confirmed: boolean, pull: unknown, person: string): Result {
  if (!confirmed) return fail("you did not confirm the approval and merge from GitHub Mobile");
  if (!isRecord(pull) || pull["merged"] !== true) return fail("GitHub shows the pull request as not merged");
  const by = isRecord(pull["merged_by"]) ? pull["merged_by"]["login"] : undefined;
  return by === person ? pass(`merged by ${person}`) : fail(`merged by ${String(by)}, not by ${person}`);
}

/**
 * After the push of a merge of the default branch into a PR the person approved: their latest review, and GitHub's
 * mergeable state once the required checks passed. A failed check that is not required, as the job "secret", makes
 * that state "unstable", which still merges; "blocked" means someone must approve again.
 */
export function updateOutcome(reviews: unknown, mergeable: unknown, person: string): Result {
  const state = latestState(reviews, person);
  const detail = `your latest review is ${String(state)}, GitHub's mergeable state ${String(mergeable)}`;
  if (state === "DISMISSED" || mergeable === "blocked") return fail(detail);
  return state === "APPROVED" && (mergeable === "clean" || mergeable === "unstable") ? pass(detail) : unknown(detail);
}

export function parseJobs(answer: unknown): Job[] {
  return records(isRecord(answer) ? answer["jobs"] : undefined).map((job) => ({
    name: String(job["name"]),
    conclusion: typeof job["conclusion"] === "string" ? job["conclusion"] : null,
    steps: records(job["steps"]).map((step) => ({
      name: String(step["name"]),
      conclusion: typeof step["conclusion"] === "string" ? step["conclusion"] : null,
    })),
  }));
}

const MARK: Record<Verdict, string> = { pass: "PASS", fail: "FAIL", unknown: " ?? " };

export function formatChecklist(header: string, results: Results): { text: string; ok: boolean } {
  const ids = Object.keys(CHECKS).filter((id): id is CheckId => id in CHECKS);
  const lines = [header];
  let passed = 0;
  for (const id of ids) {
    const result = results[id] ?? unknown("not reached: an earlier step ended the probe");
    if (result.verdict === "pass") passed += 1;
    lines.push(`  ${MARK[result.verdict]}  ${CHECKS[id]}`, `        ${result.detail}`);
  }
  lines.push(`${passed} of ${ids.length} checks passed.`);
  return { text: `${lines.join("\n")}\n`, ok: passed === ids.length };
}
