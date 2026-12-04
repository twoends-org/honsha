// Who "the person" is on a repository (design §7, §14): an account with admin rights on it, other than the account
// gh is signed in as. The agent account only ever has write, and an admin could change the repository's rules
// anyway, so admin is a line the server already draws. `start` lets work begin on an issue such an account wrote or
// gave a 👍; `pr` requests their review on each PR it opens, and again on an update of a commit they did not approve.
import { CliError } from "./errors.ts";
import { programMessage } from "./exec.ts";
import { ghOk, type GhRunner } from "./gh.ts";

/** The login gh is signed in as, in lower case. */
export async function agentLogin(gh: GhRunner): Promise<string> {
  const login = (await ghOk(gh, ["api", "user", "--jq", ".login"])).trim().toLowerCase();
  if (login === "") throw new CliError("gh api user: no login in the answer");
  return login;
}

/** Whether `login` is the person on `repo`; `agent` comes from agentLogin. */
export async function isPerson(gh: GhRunner, repo: string, login: string, agent: string): Promise<boolean> {
  if (login.toLowerCase() === agent) return false;
  const result = await gh([
    "api",
    `repos/${repo}/collaborators/${encodeURIComponent(login)}/permission`,
    "--jq",
    ".permission",
  ]);
  if (result.code === 0) return result.stdout.trim() === "admin";
  // GitHub answers 404 for an account that is not a collaborator: not an admin. Any other failure is not an answer.
  if (/HTTP 404/.test(result.stderr)) return false;
  throw new CliError(`gh api: cannot read ${login}'s permission on ${repo}: ${programMessage(result)}`);
}

// A GitHub login: letters, digits and hyphens, at most 39 characters, never starting with a hyphen. Older accounts
// can hold a double or final hyphen, so neither is refused.
const LOGIN = /^[a-z\d][a-z\d-]{0,38}$/i;

/** Every account that is the person on `repo`; each login becomes a gh argument, so it must look like one. */
export async function people(gh: GhRunner, repo: string): Promise<string[]> {
  const agent = await agentLogin(gh);
  const admins = await ghOk(gh, [
    "api",
    "--paginate",
    `repos/${repo}/collaborators?affiliation=all&permission=admin`,
    "--jq",
    ".[].login",
  ]);
  const logins = admins
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((login) => login !== "" && login.toLowerCase() !== agent);
  const odd = logins.find((login) => !LOGIN.test(login));
  if (odd !== undefined)
    throw new CliError(
      `gh api: ${repo}'s admins include a login GitHub would not issue: ${JSON.stringify(odd.slice(0, 40))}`,
    );
  return logins;
}
