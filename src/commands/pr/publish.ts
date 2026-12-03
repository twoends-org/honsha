// Getting the branch and its PR onto GitHub. Never a force-push, never the default branch, never a merge or
// auto-merge (design §7 step 6, §14): the person approves and merges.
import { CliError } from "../../lib/errors.ts";
import { runSync } from "../../lib/exec.ts";
import { ghJson, ghOk, type GhRunner } from "../../lib/gh.ts";
import { isRecord } from "../../lib/json.ts";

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

/** Pushes the item's branch; `pr` has already refused the default branch. */
export function push(root: string, branch: string): void {
  const result = runSync("git", ["push", "--set-upstream", "origin", `refs/heads/${branch}:refs/heads/${branch}`], { cwd: root, timeoutMs: 300_000 });
  if (result.code !== 0) {
    throw new CliError(
      `git push failed: ${result.stderr.trim()}\n` +
        `Never force-push. If origin's ${branch} has commits this branch lacks, merge them, then run honsha verify and honsha review again.`,
    );
  }
}

export async function openOrUpdate(gh: GhRunner, pull: PullRequest): Promise<Published> {
  const { repo, branch, base, title, body } = pull;
  const open = await ghJson(gh, ["pr", "list", "--repo", repo, "--head", branch, "--state", "open", "--json", "number,url"]);
  const existing: unknown = Array.isArray(open) ? open[0] : undefined;
  if (isRecord(existing) && typeof existing["number"] === "number" && typeof existing["url"] === "string") {
    await ghOk(gh, ["pr", "edit", String(existing["number"]), "--repo", repo, "--title", title, "--body-file", "-"], body);
    return { url: existing["url"], action: "updated" };
  }
  const out = await ghOk(gh, ["pr", "create", "--repo", repo, "--base", base, "--head", branch, "--title", title, "--body-file", "-"], body);
  return { url: out.trim().split("\n").at(-1) ?? "", action: "opened" };
}
