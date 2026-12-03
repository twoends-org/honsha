// Whether work may start on an issue (design §7 step 1).
//
// "The person" is an account with admin rights on the issue's repository, other than the account gh is signed
// in as. The agent account only ever has write (design §14), and an admin could change the repository's rules
// anyway, so admin is a line the server already draws. Work may start when such an account wrote the issue or
// gave it a 👍: only an account can add its own reaction, and GitHub enforces that.
//
// The third case, the person's request in a session or on Telegram, cannot be checked by a script. The session
// passes `--asked` to `start` only then: a client-side claim, recorded as such; the person's approval of the
// PR's latest commit stays the gate (design §14).
import { CliError } from "../../lib/errors.ts";
import { programMessage } from "../../lib/exec.ts";
import { ghJson, ghOk, type GhRunner } from "../../lib/gh.ts";
import { isRecord } from "../../lib/json.ts";
import type { Approval } from "../../lib/state.ts";

export interface Issue {
  repo: string;
  number: number;
  title: string;
  url: string;
  body: string;
  author: string;
  /** OPEN or CLOSED, as gh reports it. */
  state: string;
}

export async function readIssue(gh: GhRunner, repo: string, number: number): Promise<Issue> {
  const value = await ghJson(gh, ["issue", "view", String(number), "--repo", repo, "--json", "title,url,body,author,state"]);
  const { title, url, body, author, state }: Record<string, unknown> = isRecord(value) ? value : {};
  const login = isRecord(author) ? author["login"] : undefined;
  if (typeof title !== "string" || typeof url !== "string" || typeof body !== "string" || typeof state !== "string" || typeof login !== "string") {
    throw new CliError(`gh issue view ${repo}#${number}: unexpected answer`);
  }
  return { repo, number, title, url, body, author: login, state };
}

export interface Approved {
  approval: Approval;
  /** Why work may start, such as "written by <login>". */
  basis: string;
}

/** How the person approved the issue, or undefined when nothing approves it. */
export async function findApproval(gh: GhRunner, issue: Issue): Promise<Approved | undefined> {
  const agent = (await ghOk(gh, ["api", "user", "--jq", ".login"])).trim().toLowerCase();
  if (agent === "") throw new CliError("gh api user: no login in the answer");
  const counts = async (login: string): Promise<boolean> => login.toLowerCase() !== agent && (await isAdmin(gh, issue.repo, login));
  if (await counts(issue.author)) return { approval: "wrote", basis: `written by ${issue.author}` };
  const reactions = await ghOk(gh, [
    "api",
    "--paginate",
    `repos/${issue.repo}/issues/${issue.number}/reactions`,
    "--jq",
    '.[] | select(.content == "+1") | .user.login',
  ]);
  const thumbsUp = new Set(reactions.split("\n").map((line) => line.trim()).filter((line) => line !== ""));
  for (const login of thumbsUp) {
    if (await counts(login)) return { approval: "thumbs-up", basis: `a 👍 from ${login}` };
  }
  return undefined;
}

async function isAdmin(gh: GhRunner, repo: string, login: string): Promise<boolean> {
  const result = await gh(["api", `repos/${repo}/collaborators/${encodeURIComponent(login)}/permission`, "--jq", ".permission"]);
  if (result.code === 0) return result.stdout.trim() === "admin";
  // GitHub answers 404 for an account that is not a collaborator: not an admin. Any other failure is not an answer.
  if (/HTTP 404/.test(result.stderr)) return false;
  throw new CliError(`gh api: cannot read ${login}'s permission on ${repo}: ${programMessage(result)}`);
}
