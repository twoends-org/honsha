// Getting the branch and its PR onto GitHub. Never a force-push, never the default branch, never a merge or
// auto-merge (design §7 step 6, §14): the person approves and merges. A PR it opens requests the person's review
// (lib/person.ts), which notifies them and gives them the review action on GitHub Mobile; an update leaves the
// review requests as they are.
import { CliError } from "../../lib/errors.ts";
import { runSync } from "../../lib/exec.ts";
import { ghJson, ghOk, type GhRunner } from "../../lib/gh.ts";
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

/** What publish does once the branch is pushed: update the branch's open PR, or open one for these reviewers. */
export type Target = { update: { number: number; url: string; title: string } } | { reviewers: string[] };

/** Decided before the push, so that a refusal leaves nothing pushed. */
export async function targetOf(gh: GhRunner, repo: string, branch: string): Promise<Target> {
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
  if (hasFields(existing, { number: "number", url: "string", title: "string" }))
    return { update: { number: existing.number, url: existing.url, title: existing.title } };
  const reviewers = await people(gh, repo);
  if (reviewers.length === 0) {
    throw new CliError(
      `no account other than the one gh is signed in as has admin rights on ${repo}, ` +
        `so no one could approve a PR: the person gives the repository an admin first`,
    );
  }
  return { reviewers };
}

/** Pushes the item's branch; `pr` has already refused the default branch. */
export function push(root: string, branch: string): void {
  const result = runSync("git", ["push", "--set-upstream", "origin", `refs/heads/${branch}:refs/heads/${branch}`], {
    cwd: root,
    timeoutMs: 300_000,
  });
  if (result.code !== 0) {
    throw new CliError(
      `git push failed: ${result.stderr.trim()}\n` +
        `Never force-push. If origin's ${branch} has commits this branch lacks, ` +
        `merge them, then run honsha verify and honsha review again.`,
    );
  }
}

export async function publish(gh: GhRunner, pull: PullRequest, target: Target): Promise<Published> {
  const { repo, branch, base, title, body } = pull;
  if ("update" in target) {
    // An edit that sends the PR's unchanged title along with its body starts no pull_request_target run, so no
    // `names` run on the new body (.github/workflows/names.yml): the title goes only when it changed.
    const retitle = title === target.update.title ? [] : ["--title", title];
    await ghOk(gh, ["pr", "edit", String(target.update.number), "--repo", repo, ...retitle, "--body-file", "-"], body);
    return { url: target.update.url, action: "updated" };
  }
  const create = [
    "pr",
    "create",
    "--repo",
    repo,
    "--base",
    base,
    "--head",
    branch,
    "--title",
    title,
    "--body-file",
    "-",
    "--reviewer",
    target.reviewers.join(","),
  ];
  const out = await ghOk(gh, create, body);
  return { url: out.trim().split("\n").at(-1) ?? "", action: "opened" };
}
