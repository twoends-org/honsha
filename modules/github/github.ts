// What the plugin asks GitHub through `gh`, in the repository's folder, and what it knows of its commands.

import { type Answer, asker, spawner, unknownBy } from "../../base/host.ts";
import type { Asking, Proposal, Said } from "../../base/module.ts";

/** Whether a remote's address is of GitHub: github.com, a GitHub Enterprise server whose name says so, or `ghe.com`. */
export function isGitHub(address: string): boolean {
  const host = /^(?:[a-z+]+:\/\/)?(?:[^@/]+@)?([^:/]+)/i.exec(address.trim())?.[1]?.toLowerCase() ?? "";
  return /(^|\.)github\./.test(host) || /(^|\.)ghe\.com$/.test(host);
}

/** An answer of `gh api … --jq <a field that is true or false>`, by what each of the two says. */
export function either<Yes extends string, No extends string>(answer: Answer, yes: Yes, no: No): Said<Yes | No> {
  const said = answer.status === 0 ? answer.stdout.trim() : "";
  return said === "true" ? yes : said === "false" ? no : unknownBy(answer);
}

/**
 * Whether GitHub warns of vulnerable dependencies, by the answer of `gh api repos/{owner}/{repo}/vulnerability-alerts`:
 * no content where the alerts are on, and "not found" where they are off, as to a user who does not administer the
 * repository, since only an administrator reads that setting. `rights` then says which of the two it is, by the answer
 * of `gh api repos/{owner}/{repo} --jq .permissions.admin`.
 */
export function warningsBy(alerts: Answer, rights: () => Answer): Said<"on" | "off"> {
  if (alerts.status === 0) return "on";
  const why = unknownBy(alerts);
  if (!/\bHTTP 404\b/.test(why.unknown)) return why;
  const administers = either(rights(), "yes", "no");
  if (administers === "yes") return "off";
  const user =
    administers === "no"
      ? "gh's user does not: the person looks for it in the repository's settings"
      : `whether gh's user does is not known: ${administers.unknown}`;
  return {
    unknown: `GitHub answers "not found" to a user who does not administer the repository, and ${user}`,
  };
}

/** The questions to GitHub of one repository, all under one limit: gh is started with no shell, so it stops it. */
export function asked(root: string): Asking {
  const ask = asker(spawner(["gh", "api"], root));
  const repository = "repos/{owner}/{repo}";
  return {
    readers: () => either(ask(repository, "--jq", ".private"), "some", "anyone"),
    protects: (branch) => either(ask(`${repository}/branches/${branch}`, "--jq", ".protected"), "yes", "no"),
    warns: () =>
      warningsBy(ask(`${repository}/vulnerability-alerts`), () => ask(repository, "--jq", ".permissions.admin")),
  };
}

export const propose = ({ base, branch, title, file }: Proposal): string[] => [
  "Open the pull request:",
  `  gh pr create --base ${base} --head ${branch} --title=${title} --body-file=${file}`,
  "Where the branch's pull request is open already, as after a reopen, give it the new text instead:",
  `  gh pr edit ${branch} --title=${title} --body-file=${file}`,
];

/** What `gh api` is given to merge: the address of a pull request's merge or of a branch's, or the action's name. */
const API_MERGES =
  /\/pulls\/\d+\/merge\b|\brepos\/[^/\s]+\/[^/\s]+\/merges\b|mergePullRequest|enablePullRequestAutoMerge/i;

/** Whether a command of `gh` merges, or approves a pull request, by its own command or through `gh api`. */
export function refuses(words: string[]): "merges" | "approves" | null {
  const [, group, action] = words;
  const given = words.slice(2).join(" ");
  if ((group === "pr" && action === "merge") || (group === "api" && API_MERGES.test(given))) return "merges";
  const approves =
    group === "pr" && action === "review" && words.some((word) => /^(--approve|-[a-zA-Z]*a[a-zA-Z]*)$/.test(word));
  return approves || (group === "api" && /\bAPPROVE\b/.test(given)) ? "approves" : null;
}
