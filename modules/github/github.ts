// What the plugin asks GitHub through `gh`, in the repository's folder, and what it knows of its commands.

import { git } from "../../base/git.ts";
import { type Answer, type Ask, asker, spawner, unknownBy } from "../../base/host.ts";
import type { Asking, Proposal } from "../../base/module.ts";
import { alertsBy } from "./alerts.ts";
import { either, REPOSITORY, settingsBy } from "./settings.ts";

/** Whether a remote's address is of GitHub: github.com, a GitHub Enterprise server whose name says so, or `ghe.com`. */
export function isGitHub(address: string): boolean {
  const host = /^(?:[a-z+]+:\/\/)?(?:[^@/]+@)?([^:/]+)/i.exec(address.trim())?.[1]?.toLowerCase() ?? "";
  return /(^|\.)github\./.test(host) || /(^|\.)ghe\.com$/.test(host);
}

/** A repository's address by HTTPS, by SSH, or in SSH's short form, where a host of one letter would be a drive. */
const BY_HTTPS = /^https?:\/\/(?:[^@/\\?#]+@)?([a-z0-9][\w.-]*)(?::\d+)?\/([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/i;
const BY_SSH =
  /^(?:ssh:\/\/(?:[^@/\\?#]+@)?([a-z0-9][\w.-]*)(?::\d+)?\/|(?:[^@/\\?#:]+@)?([a-z0-9][\w.-]+):\/?)([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/i;

/** What tells gh which repository is meant, as variables of its environment, or why nothing is to be asked of it. */
type Named = { GH_HOST: string; GH_REPO: string } | { why: string };

/**
 * How gh is told of the repository of `origin`, by its address: always both the host and the repository, or nothing is
 * asked. Left to itself gh asks its default host, whatever the remote's, and takes a remote named `upstream`, or the
 * `GH_REPO` of the environment, before `origin`: it would read, and write, another repository.
 *
 * The host is GitHub's own, github.com or one under `ghe.com`, or the one of the person's `GH_HOST`, and no other: the
 * address is the repository's to choose, and gh sends the enterprise token of the environment to whatever host it is
 * told of. By SSH the address may hold a name that the machine gives a host, as `github.com-work`: `hostnameOf` says
 * which host that is, or why it is not known. It is given the name as it is written: SSH tells capitals apart.
 */
export function namedBy(
  address: string,
  ownHost: string,
  hostnameOf: (name: string) => string | { why: string },
): Named {
  const [, web, webRepository] = BY_HTTPS.exec(address.trim()) ?? [];
  const [, byUrl, byShortForm, sshRepository] = BY_SSH.exec(address.trim()) ?? [];
  const name = web ?? byUrl ?? byShortForm;
  const repository = webRepository ?? sshRepository;
  if (name === undefined || repository === undefined)
    return { why: "there is no `origin`, or its address names no repository of a host" };
  const known = (written: string): string | null => {
    const host = written.toLowerCase();
    // github.com is reached by SSH under `ssh.github.com` too, which answers no question.
    if (/^([a-z0-9-]+\.)?github\.com$/.test(host)) return "github.com";
    return /^[a-z0-9-]+\.ghe\.com$/.test(host) || host === ownHost.toLowerCase() ? host : null;
  };
  const inAddress = known(name);
  if (inAddress !== null) return { GH_HOST: inAddress, GH_REPO: repository };
  const hostname = web === undefined ? hostnameOf(name) : name;
  if (typeof hostname !== "string") return hostname;
  const host = known(hostname);
  if (host !== null) return { GH_HOST: host, GH_REPO: repository };
  return {
    why: `\`origin\` is on ${hostname}: where that is a server of GitHub Enterprise, the person sets GH_HOST to its name`,
  };
}

/** How long SSH may take to read its configuration, which asks no host: it may start a program that the person names. */
const SSH_SECONDS = 5;

/** What tells gh of the repository of `origin`, in the repository at `root`. */
function named(root: string, start: typeof spawner): Named {
  const hostnameOf = (name: string): string | { why: string } => {
    const answer = asker(start(["ssh", "-G"], root), SSH_SECONDS)([name]);
    const hostname = answer.status === 0 ? /^hostname (\S+)/im.exec(answer.stdout)?.[1] : undefined;
    return hostname ?? { why: `ssh does not say which host \`${name}\` is: ${unknownBy(answer).unknown}` };
  };
  return namedBy(git(root, "remote", "get-url", "origin") ?? "", process.env.GH_HOST ?? "", hostnameOf);
}

/**
 * The questions to GitHub of `origin`'s repository, all under one limit: gh is started with no shell, so it stops it.
 * `start` is another than the one that starts programs in a test alone.
 */
export function asked(root: string, seconds?: number, start = spawner): Asking {
  const origin = named(root, start);
  const ask: Ask =
    "why" in origin
      ? (): Answer => ({ status: null, stdout: "", stderr: origin.why })
      : asker(start(["gh", "api"], root, origin), seconds);
  return {
    readers: () => either(ask([REPOSITORY, "--jq", ".private"]), "some", "anyone"),
    settings: (branch) => settingsBy(ask, branch),
    vulnerabilities: () => alertsBy(ask),
  };
}

/**
 * The lines that open the pull request on the repository of `origin`: gh, told of none, may open it on the one that
 * this was forked from. Where the address of `origin` does not say which it is, the session is told to look first.
 */
export function propose({ root, base, branch, title, file }: Proposal, start = spawner): string[] {
  const origin = named(root, start);
  const repository = "why" in origin ? "" : ` --repo=${origin.GH_HOST}/${origin.GH_REPO}`;
  return [
    ...("why" in origin
      ? [`The repository is not named to gh below, since ${origin.why}. See that it takes the one of \`origin\`.`]
      : []),
    "Open the pull request:",
    `  gh pr create${repository} --base ${base} --head ${branch} --title=${title} --body-file=${file}`,
    "Where the branch's pull request is open already, as after a reopen, give it the new text instead:",
    `  gh pr edit ${branch}${repository} --title=${title} --body-file=${file}`,
  ];
}

/** What `gh api` is given to merge: the address of a pull request's merge or of a branch's, or the action's name. */
const API_MERGES =
  /\/pulls\/\d+\/merge\b|\b(?:repos\/[^/\s]+|repositories)\/[^/\s]+\/merges\b|mergePullRequest|enablePullRequestAutoMerge/i;

/**
 * The start of an address under a repository or an organisation. The names may be in a variable, one for both of a
 * repository's or one for each, and are empty where a command inside the line gives them. A file of the repository, under
 * `contents/`, may have the same name as what the person alone changes.
 */
const HOLDER = /^(?:repos\/(?:[^/$][^/]*\/[^/]*|(?:\$[^/]*)?(?:\/(?!contents\/)[^/]*)?)|orgs\/[^/]*)\//;

/** What holds the branches, the warnings and the secrets there, with what is under it. */
const HOLDS = new RegExp(
  `${HOLDER.source}(?:rulesets|branches/.*/protection|vulnerability-alerts|` +
    "(?:actions|dependabot|codespaces|environments/[^/]*)/secrets)(?:/.*)?$",
);

/** One collaborator of a repository or of an organisation, or one invitation to a repository. */
const COLLABORATORS =
  /^(?:repos\/(?:[^/$][^/]*\/[^/]*|[^/]*\/(?!contents\/)[^/]*)\/(?:collaborators|invitations)|orgs\/[^/]*\/outside_collaborators)\/[^/]*\/?$/;

/**
 * The same where one variable, or a command inside the line, gives the repository's owner and name: or gives the owner
 * alone, and the repository has one of these names. There a POST makes what is under the repository, as in
 * `repos/$OWNER/invitations/issues`, but where the last name is a number or is not known.
 */
const maybeCollaborators = (address: string, method: string): boolean =>
  /^repos\/(?:\$[^/]*)?\/(?:collaborators|invitations)\/[^/]*\/?$/.test(address) &&
  (method !== "POST" || /\/(?:\d*|\$[^/]*)\/?$/.test(address));

/** The same changes by their names in GraphQL, where each is called. */
const API_SETS =
  /\b(?:updateRepository(?:WebCommitSignoffSetting)?|(?:un)?archiveRepository|(?:create|update|delete)(?:RepositoryRuleset|BranchProtectionRule)|removeOutsideCollaborator)\s*\(/;

/** The method that the words of `gh api` ask with: the one given, or with none a POST where they send something. */
function methodOf(words: string[]): string {
  let method: string | null = null;
  let sends = false;
  for (const [at, word] of words.entries()) {
    const given = /^(?:-i*X(.*)|--method(=.*)?)$/.exec(word);
    if (given !== null) method = (given[1] || given[2] || words[at + 1] || "").replace(/^=/, "");
    else if (/^(-i*[fF]|--(raw-)?field|--input)/.test(word)) sends = true;
  }
  return (method ?? (sends ? "POST" : "GET")).toUpperCase();
}

/**
 * Whether the address is the repository's own, asked by a method that changes it. With a name in a variable,
 * `repos/$OWNER/app` is written as `repos/$REPOSITORY/issues` is. There only a change or a deletion is taken for one of
 * the repository or of its settings, since what is made under a name such as `issues` is made by another method, and
 * what is deleted there is a setting, but for the person's subscription.
 */
function setsRepository(address: string, method: string): boolean {
  if (!/^repos\/[^/]*(\/[^/]*)?\/?$/.test(address)) return false;
  if (/^repos\/(?:[^/]*\/?$|[^/$][^/]*\/[^/]|[^/]*\/[${])/.test(address)) return true;
  return method === "PATCH" || (method === "DELETE" && !/\/subscription\/?$/.test(address));
}

/**
 * The query of GraphQL among the words of `gh api`, without the texts inside it, which call nothing. One that comes from
 * a file, from a variable or from a here-document is in no word, and is not read.
 */
const queriesIn = (words: string[]): string =>
  words
    .filter((word) => /^(-i*[fF]=?|--(raw-)?field=)?query=/.test(word))
    .join("\n")
    .replace(/"(\\.|[^"\\])*"/g, "");

/** Whether the words of `gh api` change the repository's settings, its branches' rules, its secrets or its collaborators. */
function setsByApi(words: string[]): boolean {
  // GitHub answers for a repository by its number too, and there what is under it has the same names.
  const addresses = words.map((word) =>
    word
      .replace(/^https?:\/\/[^/]+\/(api\/v3\/)?|^\//, "")
      .replace(/\?.*$/, "")
      .replace(/^repositories\/[^/]*/, "repos/by/number"),
  );
  if (addresses.includes("graphql")) return API_SETS.test(queriesIn(words));
  const method = methodOf(words);
  if (method === "GET" || method === "HEAD") return false;
  return addresses.some(
    (each) =>
      HOLDS.test(each) || COLLABORATORS.test(each) || maybeCollaborators(each, method) || setsRepository(each, method),
  );
}

/**
 * The group and the action of a command of `gh`, as `pr` and `merge`. gh takes any option before them with the word
 * after it, but for one that holds `=` or a value of its own, and for `--help`, which a later `--help=false`
 * takes back. `--version` is the other that takes none, but gh runs no command that has it.
 */
function groupAndAction(words: string[]): string[] {
  const found: string[] = [];
  for (let at = 1; at < words.length && found.length < 2; at++) {
    const word = words[at] ?? "";
    if (word !== "--help" && /^(--[^=]+|-[^-=])$/.test(word)) at++;
    else if (word !== "" && !word.startsWith("-")) found.push(word);
  }
  return found;
}

/**
 * Whether `gh auth` has the session act as another account: gh may hold the person's own beside the one of the
 * sessions, and theirs may be what administers the repository. A token that is printed is an account too, for whoever
 * gives it back to gh: of one that is named, or by `status`, which prints that of each. And so are other rights of the
 * account in use, which `refresh` asks for or takes away: the person's yes in the browser would be to what they did not ask.
 */
function changesAccount(action: string, words: string[]): boolean {
  if (action === "token") return words.some((word) => /^(-u|--user(=|$))/.test(word));
  if (action === "status") return words.some((word) => /^(-a*t|--show-token)/.test(word));
  return /^(switch|login|logout|refresh)$/.test(action);
}

/**
 * Whether a command of `gh` merges, approves a pull request, or changes the repository's settings, by its own command
 * or through `gh api`, or changes the account that it works as or the rights of its sign-in.
 */
export function refuses(words: string[]): "merges" | "approves" | "settings" | "account" | null {
  const [group, action = ""] = groupAndAction(words);
  const given = words.slice(2).join(" ");
  if ((group === "pr" && action === "merge") || (group === "api" && API_MERGES.test(given))) return "merges";
  const approves =
    group === "pr" && action === "review" && words.some((word) => /^(--approve|-[a-zA-Z]*a[a-zA-Z]*)=?$/.test(word));
  if (approves || (group === "api" && /\bAPPROVE\b/.test(given))) return "approves";
  if (group === "auth" && changesAccount(action, words)) return "account";
  const sets =
    (group === "repo" && /^(edit|rename|archive|unarchive|delete)$/.test(action)) ||
    (group === "secret" && /^(set|delete|remove)$/.test(action));
  return sets || (group === "api" && setsByApi(words)) ? "settings" : null;
}
