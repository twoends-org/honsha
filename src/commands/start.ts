// `honsha start <owner/repo>#<n> [--asked]`: opens a work item (design §4, §7 step 1).
//
// It reads the issue, checks that the person approved the work (start/approval.ts), picks the item's branch
// and worktree (start/place.ts) and writes the work item there, which `context`, `review` and `pr` read.
// Run again for the same item, it refreshes the title and intent; a worktree holds one item only.
import { BUDGET } from "../lib/budgets.ts";
import { parseCommandArgs } from "../lib/command.ts";
import { CliError, EXIT, usageError } from "../lib/errors.ts";
import { realIO, type GitHubIO } from "../lib/gh.ts";
import { repoRoot } from "../lib/git.ts";
import { readWorkItem, writeWorkItem, type WorkItem } from "../lib/state.ts";
import { findApproval, readIssue, type Approved, type Issue } from "./start/approval.ts";
import { choosePlace, itemBranch, type Place } from "./start/place.ts";

export const summary = "Opens a work item from an issue the person approved, on its own branch and worktree.";

const USAGE =
  "usage: honsha start <owner/repo>#<n> [--asked]\n  --asked  only when the person asked for this item in " +
  "this session or through the hub";
const TARGET = /^([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)#([1-9][0-9]*)$/;

export async function run(args: string[]): Promise<number> {
  const parsed = parseCommandArgs(
    { args, options: { asked: { type: "boolean", default: false } }, allowPositionals: true },
    USAGE,
  );
  const [target, ...more] = parsed.positionals;
  if (target === undefined || more.length > 0) throw usageError(`one issue expected\n${USAGE}`);
  return start(process.cwd(), target, { asked: parsed.values.asked }, realIO);
}

export async function start(cwd: string, target: string, options: { asked: boolean }, io: GitHubIO): Promise<number> {
  const [, repo, digits] = TARGET.exec(target) ?? [];
  if (repo === undefined || digits === undefined) throw usageError(`not an issue: "${target}"\n${USAGE}`);
  const number = Number(digits);
  const root = repoRoot(cwd);
  const open = readWorkItem(root);
  if (open && (open.repo.toLowerCase() !== repo.toLowerCase() || open.number !== number)) {
    throw new CliError(`this worktree already holds the work item ${open.repo}#${open.number}: one item per worktree`);
  }

  const issue = await readIssue(io.gh, repo, number);
  if (issue.state !== "OPEN")
    throw new CliError(`${target} is ${issue.state.toLowerCase()}: work starts only on an open issue`);
  const approved: Approved | undefined = options.asked
    ? { approval: "asked", basis: "the person's request in a session (--asked)" }
    : await findApproval(io.gh, issue);
  if (approved === undefined) {
    throw new CliError(
      `${target} is not approved for work: ${issue.author} wrote it, and no account with admin rights on ${repo} ` +
        `other than gh's own wrote it or gave it a 👍.\n` +
        "Work starts on an issue the person wrote or gave a 👍, or on the person's own request: ask them.",
    );
  }

  const place: Place = open
    ? { dir: root, branch: open.branch, made: "nothing" }
    : choosePlace(root, number, issue.title);
  const item: WorkItem = {
    repo,
    number,
    title: issue.title,
    url: issue.url,
    author: issue.author,
    approval: approved.approval,
    intent: intentOf(issue),
    branch: place.branch,
    startedAt: open?.startedAt ?? io.now().toISOString(),
  };
  writeWorkItem(place.dir, item);
  io.write(`${report(item, approved.basis, place, issue.invisible)}\n`);
  return EXIT.ok;
}

/**
 * The issue's whole body, which `readIssue` bounds, or its title when the body is empty. The review pack holds all of
 * it; the session's context holds its start (`intentText`).
 */
export function intentOf(issue: Pick<Issue, "title" | "body">): string {
  const body = issue.body.replace(/\r\n/g, "\n").trim();
  return body === "" ? issue.title : body;
}

/**
 * The largest item `start` writes for an issue of `repo`, as the session context holds it, which `verify` measures the
 * context with (design §8): GitHub's longest issue title, 256 chars, and so the longest branch; an intent as long as
 * the context holds, opening a Markdown code block, whose fence makes the intent's own one longer; the longest approval
 * wording; an author at GitHub's longest account name, 39 chars; a 6-digit issue number. GitHub's docs state neither
 * limit: https://github.com/dead-claudia/github-limits tested them. Not bounded: a title of characters outside the BMP
 * (two UTF-16 units each, so up to 256 more), a longer run of backticks in the intent, and the branch of a session that
 * `start` takes as it is.
 */
export function fullSizeItem(repo: string): WorkItem {
  const number = 999_999;
  const title = "t".repeat(256);
  const url = `https://github.com/${repo}/issues/${number}`;
  return {
    repo,
    number,
    title,
    url,
    author: "a".repeat(39),
    approval: "asked",
    intent: "```".padEnd(BUDGET.intentChars, "i"),
    branch: itemBranch(number, title),
    startedAt: "",
  };
}

/** `invisible`: the characters readIssue removed, said so that it is never silent. */
function report(item: WorkItem, basis: string, place: Place, invisible: number): string {
  const removed =
    invisible === 0
      ? ""
      : `\nThe issue held ${invisible} invisible characters (zero-width, bidi, tag or the like), ` +
        `removed from the item: a person does not see them, and they can hide instructions.`;
  const head = `honsha start: ${item.repo}#${item.number} "${item.title}". Approval: ${basis}.${removed}`;
  if (place.made === "worktree")
    return `${head}\nNew branch ${item.branch} in a new worktree. Work only there: cd "${place.dir}"`;
  if (place.made === "branch") return `${head}\nNew branch ${item.branch}, in this worktree.`;
  return `${head}\nWorking here, on branch ${item.branch}.`;
}
