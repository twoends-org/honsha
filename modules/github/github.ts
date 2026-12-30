// What the plugin asks GitHub through `gh`, in the repository's folder, and how a session proposes a change by it.

import { git } from "../../base/git.ts";
import { type Answer, type Ask, asker, spawner, unknownBy } from "../../base/host.ts";
import type { Asking, Proposal } from "../../base/module.ts";
import { alertsBy, codeAlertsBy, FIRST_OF_ALERTS } from "./alerts.ts";
import { limits } from "./limits.ts";
import { failedChecksBy, pullRequestBy } from "./pull-requests.ts";
import { remembering } from "./questions.ts";
import { checkBy, readersBy, settingsBy } from "./settings.ts";

/** A GitHub Enterprise server is known only by a name that says so, as `github.example.com`. */
export function isGitHub(address: string): boolean {
  const host = /^(?:[a-z+]+:\/\/)?(?:[^@/]+@)?([^:/]+)/i.exec(address.trim())?.[1]?.toLowerCase() ?? "";
  return /(^|\.)github\./.test(host) || /(^|\.)ghe\.com$/.test(host);
}

/** In SSH's short form, `host:owner/name`, a host of one letter would be a drive. */
const BY_HTTPS = /^https?:\/\/(?:[^@/\\?#]+@)?([a-z0-9][\w.-]*)(?::\d+)?\/([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/i;
const BY_SSH =
  /^(?:ssh:\/\/(?:[^@/\\?#]+@)?([a-z0-9][\w.-]*)(?::\d+)?\/|(?:[^@/\\?#:]+@)?([a-z0-9][\w.-]+):\/?)([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/i;

type Named = { GH_HOST: string; GH_REPO: string } | { why: string };

/**
 * gh is told both the host and the repository, or is not asked: left to itself it asks its default host, and takes a
 * remote named `upstream`, or the environment's `GH_REPO`, before `origin`.
 * The host is GitHub's own or the person's `GH_HOST`, and no other: the address is the repository's to choose, and gh
 * sends the enterprise token of the environment to whatever host it is told of.
 * `hostnameOf` says which host a name of the machine's SSH is, as `github.com-work`. It is given the name as it is
 * written, since SSH tells capitals apart.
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

/** SSH asks no host for its configuration, but may start a program that the person names there. */
const SSH_SECONDS = 5;

function named(root: string, start: typeof spawner): Named {
  const hostnameOf = (name: string): string | { why: string } => {
    const answer = asker(start(["ssh", "-G"], root), SSH_SECONDS)([name]);
    const hostname = answer.status === 0 ? /^hostname (\S+)/im.exec(answer.stdout)?.[1] : undefined;
    return hostname ?? { why: `ssh does not say which host \`${name}\` is: ${unknownBy(answer).unknown}` };
  };
  return namedBy(git(root, "remote", "get-url", "origin") ?? "", process.env.GH_HOST ?? "", hostnameOf);
}

/**
 * By `GH_DEBUG`, or the older `DEBUG` where that one is not set, gh writes its requests and their answers before the
 * reason of an error. This turns off both.
 */
const QUIET = { GH_DEBUG: "0" };

/** Of this process: a command that asks from time to time holds to what GitHub refused before. */
const LIMITS = limits();

export function asked(root: string, seconds?: number, start = spawner, held = LIMITS): Asking {
  const origin = named(root, start);
  const ask: Ask =
    "why" in origin
      ? (): Answer => ({ status: null, stdout: "", stderr: "", why: origin.why })
      : asker(start(["gh", "api", "--include"], root, { ...origin, ...QUIET }), seconds, held);
  const host = remembering(ask);
  const once: Ask = (args) => host.read(...args);
  /** Who asks for the one asks for the other too: it is the review of the upkeep. */
  const ofAlerts = (): Ask => {
    host.ahead(FIRST_OF_ALERTS);
    return once;
  };
  return {
    readers: () => readersBy(once),
    settings: (branch, checks) => settingsBy(host, branch, checks),
    check: (commit, name) => checkBy(once, commit, name),
    pullRequest: (branch, base) => pullRequestBy(once, branch, base),
    failedChecks: (commit) => failedChecksBy(once, commit),
    vulnerabilities: () => alertsBy(ofAlerts()),
    codeAlerts: () => codeAlertsBy(ofAlerts(), new Date()),
  };
}

/** gh, told of no repository, may open the pull request on the one that this was forked from. */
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
