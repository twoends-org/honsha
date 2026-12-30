// How the pull request of a branch stands on GitHub, and which checks of its commit failed.

import { type Ask, unknownBy } from "../../base/host.ts";
import { isObject } from "../../base/json.ts";
import type { PullRequest, Said } from "../../base/module.ts";
import { ofList, parsed, REPOSITORY } from "./questions.ts";
import { isActions, MOST, wholeList } from "./settings.ts";

/**
 * The `head` of the question names an owner, who may have a copy of the repository with a branch of the same name: only
 * one whose branch is in this repository counts.
 *
 * GitHub passes over a `head` that it does not read and gives the pull requests of every branch, so the answer has to
 * name the two branches too.
 */
export function pullRequestBy(ask: Ask, branch: string, base: string): PullRequest | Said<"none"> {
  const last = `state=all&sort=created&direction=desc&per_page=${MOST}&base=${encodeURIComponent(base)}&head={owner}:${encodeURIComponent(branch)}`;
  const fields =
    "state, merged: (.merged_at != null), branch: .head.ref, base: .base.ref, commit: .head.sha, own: (.head.repo.id == .base.repo.id)";
  const answer = ask([`${REPOSITORY}/pulls?${last}`, "--jq", ofList(`[.[] | {${fields}}]`)]);
  const held = parsed(answer);
  if (!Array.isArray(held)) return unknownBy(answer);
  if (!held.every(isObject) || held.some((each) => each.branch !== branch || each.base !== base))
    return unknownBy(answer);
  const found = held.find(({ own }) => own === true);
  if (found === undefined)
    return held.length < MOST
      ? "none"
      : { unknown: `the last ${MOST} pull requests of a branch of this name are of copies of the repository` };
  const { state, merged, commit } = found;
  if (typeof commit !== "string") return unknownBy(answer);
  if (merged === true) return { state: "merged", commit };
  return state === "open" || state === "closed" ? { state, commit } : unknownBy(answer);
}

const workflowRuns = (commit: string): string => `${REPOSITORY}/actions/runs?head_sha=${commit}&per_page=${MOST}`;

const OWN_RUNS = ".workflow_runs[] | {suite: .check_suite_id, own: (.head_repository.id == .repository.id)}";

/** What GitHub ends a run with that did not pass. One that was cancelled, or that waits for a person, did not fail. */
const FAILED = new Set<unknown>(["failure", "timed_out", "startup_failure"]);

/**
 * An app says how a commit stands by a run of a check, or by a status in the older way. A fork may hold the same commit,
 * so of GitHub Actions only what this repository's own branches began counts.
 */
export function failedChecksBy(ask: Ask, commit: string): string[] | Said<"running"> {
  const of = `${REPOSITORY}/commits/${commit}`;
  const fields = "name, status, conclusion, app: .app.slug, suite: .check_suite.id";
  const all = wholeList(ask, `${of}/check-runs?per_page=${MOST}`, `.check_runs[] | {${fields}}`);
  if (!Array.isArray(all)) return all;
  const begun = all.some(isActions) ? wholeList(ask, workflowRuns(commit), OWN_RUNS) : [];
  if (!Array.isArray(begun)) return begun;
  const own = new Set(begun.filter((each) => each.own === true).map(({ suite }) => suite));
  const runs = all.filter((run) => !isActions(run) || own.has(run.suite));
  const statuses = wholeList(ask, `${of}/status?per_page=${MOST}`, ".statuses[] | {name: .context, state}");
  if (!Array.isArray(statuses)) return statuses;
  if (runs.some(({ status }) => status !== "completed") || statuses.some(({ state }) => state === "pending"))
    return "running";
  const failed = [
    ...runs.filter(({ conclusion }) => FAILED.has(conclusion)),
    ...statuses.filter(({ state }) => state === "failure" || state === "error"),
  ];
  return [...new Set(failed.map(({ name }) => String(name)))];
}
