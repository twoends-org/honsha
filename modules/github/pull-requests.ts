// How the pull request of a branch stands on GitHub, and which checks of its commit failed.

import { type Ask, unknownBy } from "../../base/host.ts";
import { isObject } from "../../base/json.ts";
import type { PullRequest, Said } from "../../base/module.ts";
import { MOST, ofList, parsed, REPOSITORY, wholeList } from "./settings.ts";

/**
 * GitHub passes over a `head` that it does not read and gives the pull requests of every branch, so the answer has to
 * name the branch too.
 */
export function pullRequestBy(ask: Ask, branch: string): PullRequest | Said<"none"> {
  const last = `state=all&sort=created&direction=desc&per_page=1&head={owner}:${encodeURIComponent(branch)}`;
  const fields = "state, merged: (.merged_at != null), branch: .head.ref, commit: .head.sha";
  const answer = ask([`${REPOSITORY}/pulls?${last}`, "--jq", ofList(`[.[] | {${fields}}]`)]);
  const held = parsed(answer);
  if (!Array.isArray(held)) return unknownBy(answer);
  if (held.length === 0) return "none";
  const [found] = held as unknown[];
  if (!isObject(found) || found.branch !== branch || typeof found.commit !== "string") return unknownBy(answer);
  const { state, merged, commit } = found;
  if (merged === true) return { state: "merged", commit };
  return state === "open" || state === "closed" ? { state, commit } : unknownBy(answer);
}

/** What GitHub ends a run with that did not pass. One that was cancelled, or that waits for a person, did not fail. */
const FAILED = new Set<unknown>(["failure", "timed_out", "startup_failure"]);

/** An app says how a commit stands by a run of a check, or by a status in the older way. */
export function failedChecksBy(ask: Ask, commit: string): string[] | Said<"running"> {
  const of = `${REPOSITORY}/commits/${commit}`;
  const runs = wholeList(ask, `${of}/check-runs?per_page=${MOST}`, ".check_runs[] | {name, status, conclusion}");
  if (!Array.isArray(runs)) return runs;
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
