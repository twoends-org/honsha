// Whether work may start on an issue (design §7 step 1).
//
// Work may start when the person (lib/person.ts) wrote the issue or gave it a 👍: only an account can add its own
// reaction, and GitHub enforces that.
//
// The third case, the person's request in a session or on Telegram, cannot be checked by a script. The session
// passes `--asked` to `start` only then: a client-side claim, recorded as such; the person's approval of the
// PR's latest commit stays the gate (design §14).
import { CliError } from "../../lib/errors.ts";
import { ghJson, ghOk, type GhRunner } from "../../lib/gh.ts";
import { withoutHidden } from "../../lib/invisible.ts";
import { isRecord } from "../../lib/json.ts";
import { agentLogin, isPerson } from "../../lib/person.ts";
import { MAX_INTENT_CHARS, type Approval } from "../../lib/state.ts";

export interface Issue {
  repo: string;
  number: number;
  title: string;
  url: string;
  body: string;
  author: string;
  /** OPEN or CLOSED, as gh reports it. */
  state: string;
  /** The control or invisible characters removed from the title and the body (lib/invisible.ts). */
  invisible: number;
}

export async function readIssue(gh: GhRunner, repo: string, number: number): Promise<Issue> {
  const value = await ghJson(gh, [
    "issue",
    "view",
    String(number),
    "--repo",
    repo,
    "--json",
    "title,url,body,author,state",
  ]);
  const { title, url, body, author, state }: Record<string, unknown> = isRecord(value) ? value : {};
  const login = isRecord(author) ? author["login"] : undefined;
  if (
    typeof title !== "string" ||
    typeof url !== "string" ||
    typeof body !== "string" ||
    typeof state !== "string" ||
    typeof login !== "string"
  ) {
    throw new CliError(`gh issue view ${repo}#${number}: unexpected answer`);
  }
  // The item keeps the body whole, as its intent: one longer than GitHub allowed when the kit measured it is refused.
  if (body.length > MAX_INTENT_CHARS)
    throw new CliError(
      `${repo}#${number}: the body is longer than ${MAX_INTENT_CHARS} UTF-16 units, ` +
        `above GitHub's own limit for an issue: shorten it`,
    );
  // Removed where the issue enters: the item, the session's context and the review pack never hold them.
  const [shownTitle, shownBody] = [withoutHidden(title), withoutHidden(body)];
  return {
    repo,
    number,
    title: shownTitle.text,
    url,
    body: shownBody.text,
    author: login,
    state,
    invisible: shownTitle.removed + shownBody.removed,
  };
}

export interface Approved {
  approval: Approval;
  /** Why work may start, such as "written by <login>". */
  basis: string;
}

/** How the person approved the issue, or undefined when nothing approves it. */
export async function findApproval(gh: GhRunner, issue: Issue): Promise<Approved | undefined> {
  const agent = await agentLogin(gh);
  const counts = (login: string): Promise<boolean> => isPerson(gh, issue.repo, login, agent);
  if (await counts(issue.author)) return { approval: "wrote", basis: `written by ${issue.author}` };
  const reactions = await ghOk(gh, [
    "api",
    "--paginate",
    `repos/${issue.repo}/issues/${issue.number}/reactions`,
    "--jq",
    '.[] | select(.content == "+1") | .user.login',
  ]);
  const thumbsUp = new Set(
    reactions
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line !== ""),
  );
  for (const login of thumbsUp) {
    if (await counts(login)) return { approval: "thumbs-up", basis: `a 👍 from ${login}` };
  }
  return undefined;
}
