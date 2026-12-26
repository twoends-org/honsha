// What the plugin asks GitHub through `gh`, in the repository's folder, and how a session proposes a change by it.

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
