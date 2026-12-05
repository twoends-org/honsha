// Getting the branch and its PR onto GitHub. Never a force-push, never the default branch, never a merge or
// auto-merge (design §7 step 6, §14): the person approves and merges. A PR it opens requests the person's review
// (lib/person.ts), which notifies them and gives them the review action on GitHub Mobile. GitHub ends a request once
// the review is submitted, so an update requests it again unless the person approved the commit it pushes.
import { CliError } from "../../lib/errors.ts";
import { runSync } from "../../lib/exec.ts";
import { ghJson, ghOk, type GhRunner } from "../../lib/gh.ts";
import { visibleLines } from "../../lib/invisible.ts";
import { hasFields } from "../../lib/json.ts";
import { people } from "../../lib/person.ts";

export interface Published {
  url: string;
  action: "opened" | "updated";
}

export interface PullRequest {
  /** owner/name. */
  repo: string;
  branch: string;
  /** The branch the PR merges into. */
  base: string;
  title: string;
  body: string;
}

/**
 * What publish does once the branch is pushed: update the branch's open PR, or open one, and request the review of
 * these accounts; of none on an update of a commit the person approved.
 */
export interface Target {
  update?: { number: number; url: string; title: string };
  reviewers: string[];
}

/**
 * Decided before the push, so that a refusal leaves nothing pushed. The person's approval counts as standing only when
 * their latest review, comments aside, approved `head`, the commit the push publishes: a push that changed the PR's
 * diff dismissed it, and GitHub's docs neither say when a dismissal shows in the API nor which merges of main keep an
 * approval (design §7). After a merge of main that kept it, the request asks again for a review already given, which
 * costs the person nothing.
 */
export async function targetOf(gh: GhRunner, repo: string, branch: string, head: string): Promise<Target> {
  const open = await ghJson(gh, [
    "pr",
    "list",
    "--repo",
    repo,
    "--head",
    branch,
    "--state",
    "open",
    "--json",
    "number,url,title",
  ]);
  const existing: unknown = Array.isArray(open) ? open[0] : undefined;
  const reviewers = await people(gh, repo);
  if (reviewers.length === 0) {
    throw new CliError(
      `no account other than the one gh is signed in as has admin rights on ${repo}, ` +
        `so no one could approve a PR: the person gives the repository an admin first`,
    );
  }
  if (!hasFields(existing, { number: "number", url: "string", title: "string" })) return { reviewers };
  const reviews = await ghOk(gh, [
    "api",
    "--paginate",
    `repos/${repo}/pulls/${existing.number}/reviews`,
    "--jq",
    '.[] | select(.state != "COMMENTED") | "\\(.user.login) \\(.state) \\(.commit_id)"',
  ]);
  const verdicts = reviews.split(/\r?\n/).filter((line) => reviewers.includes(line.split(" ")[0] ?? ""));
  const [, state, commit] = (verdicts.at(-1) ?? "").split(" ");
  return {
    update: { number: existing.number, url: existing.url, title: existing.title },
    reviewers: state === "APPROVED" && commit === head ? [] : reviewers,
  };
}

/** Pushes the item's branch; `pr` has already refused the default branch. */
export function push(root: string, branch: string): void {
  const result = runSync("git", ["push", "--set-upstream", "origin", `refs/heads/${branch}:refs/heads/${branch}`], {
    cwd: root,
    timeoutMs: 300_000,
  });
  if (result.code !== 0) {
    throw new CliError(
      `git push failed:\n${visibleLines(result.stderr.trim())}\n` +
        `Never force-push. If origin's ${branch} has commits this branch lacks, ` +
        `merge them, then run honsha verify and honsha review again.`,
    );
  }
}

export async function publish(gh: GhRunner, pull: PullRequest, target: Target): Promise<Published> {
  const { repo, branch, base, title, body } = pull;
  const { update, reviewers } = target;
  // gh's --add-reviewer requests the review again of an account whose request GitHub ended.
  const request = reviewers.length === 0 ? [] : [update ? "--add-reviewer" : "--reviewer", reviewers.join(",")];
  const shared = ["--repo", repo, "--body-file", "-", ...request];
  if (update) {
    // An edit that sends the PR's unchanged title along with its body starts no pull_request_target run, so no
    // `names` run on the new body (.github/workflows/names.yml): the title goes only when it changed.
    const retitle = title === update.title ? [] : ["--title", title];
    await ghOk(gh, ["pr", "edit", String(update.number), ...retitle, ...shared], body);
    return { url: update.url, action: "updated" };
  }
  const out = await ghOk(gh, ["pr", "create", "--base", base, "--head", branch, "--title", title, ...shared], body);
  return { url: out.trim().split("\n").at(-1) ?? "", action: "opened" };
}
