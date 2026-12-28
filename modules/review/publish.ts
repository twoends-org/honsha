// `honsha publish`: sends out, as one commit, a change that was made on the default branch, where the project keeps no
// work. It is the one way that a session pushes that branch, and has no option, so that none lets a change out unread.

import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { runInShell } from "../../base/commands.ts";
import { mustPassGates } from "../../base/gates.ts";
import { askingOrigin, commitTree, git, mustGit, tryGit, withoutCredentials } from "../../base/git.ts";
import { dropHooksOff } from "../../base/git-hooks.ts";
import { keeperOf } from "../../base/keeper.ts";
import { type Log, type Project, projectAt, stateFolder } from "../../base/project.ts";
import { modulesOn } from "../../base/registry.ts";
import { asCode, asData, shownBranch } from "../../base/text.ts";
import { keepTime } from "../../base/times.ts";
import { dropPassing, mustPassOnHost, type Waiting } from "./on-host.ts";
import { settingsOf } from "./settings.ts";
import { askedOf } from "./standing.ts";
import { readRounds, titleOf } from "./state.ts";

/** What the last push sent, and the commit that was judged, which the branch here was on then. */
const SENT = { out: "refs/honsha/sent", judged: "refs/honsha/judged" };

/**
 * After a run that was cut short it gives the same commit again: origin may still be taking the first, and the host's
 * checks are on that one. A signature may hold the time that it was made at, so a commit that is signed as the person
 * signs is not made anew.
 */
function joined(root: string, base: string, head: string, title: string): string {
  // Unlike `git commit`, `git commit-tree` does not sign by itself where the person signs their commits.
  const signs = git(root, "config", "--type=bool", "commit.gpgsign") === "true" ? ["--gpg-sign"] : [];
  const made = git(root, "rev-parse", "--verify", "--quiet", SENT.out);
  if (made !== null && signs.length > 0 && isJoined(root, made, base, head, title)) return made;
  const out = commitTree(root, head, ...signs, "-p", base, "-m", title, `${head}^{tree}`);
  mustGit(root, "update-ref", SENT.out, out);
  mustGit(root, "update-ref", SENT.judged, head);
  return out;
}

/** Whether a commit is the signed one that these make. */
function isJoined(root: string, commit: string, base: string, head: string, title: string): boolean {
  const [tree, dated] = (git(root, "log", "-1", "--no-show-signature", "--format=%T %cI", head) ?? "").split(" ");
  const parts = git(root, "log", "-1", "--no-show-signature", "--format=%T %cI %P%n%B", commit) ?? "";
  return (
    parts.trimEnd() === `${tree} ${dated} ${base}\n${title}` &&
    git(root, "rev-parse", "--verify", "--quiet", SENT.judged) === head &&
    /^gpgsig/m.test((git(root, "cat-file", "commit", commit) ?? "").split("\n\n")[0] ?? "")
  );
}

/**
 * Moves the default branch here to the commit that a push sent, once origin holds it: in the next run too, where a push
 * went out and seemed to fail. It moves only from the commit that was judged, so that none is lost, and otherwise gives
 * what brings the branch there.
 */
function followOut(root: string, branch: string): string | null {
  const at = (ref: string) => git(root, "rev-parse", "--verify", "--quiet", ref);
  const holds = (ref: string, commit: string) => tryGit(root, "merge-base", "--is-ancestor", commit, ref).ok;
  const [out, judged] = [at(SENT.out), at(SENT.judged)];
  if (out === null || judged === null || !holds(`refs/remotes/origin/${branch}`, out) || holds("HEAD", out))
    return null;
  if (tryGit(root, "update-ref", "-m", "honsha publish: joined", `refs/heads/${branch}`, out, judged).ok) return null;
  return `the change is out as ${out.slice(0, 7)}, and ${branch} here is not on it: \`git rebase --onto ${out} ${judged}\` brings it there, with what was committed since on top, as a change of its own`;
}

/**
 * What keeps in a change that others wrote, even in part: joined into one commit it would go out under the name of who
 * publishes, and it is the person's to let out. An author is known by the address that the commit itself holds, since
 * a `.mailmap` of the change could give one for another.
 */
function byOthers(root: string, defaultBranch: string): string | null {
  const own = /<([^<>]*)> \d+ [+-]\d+$/.exec(mustGit(root, "var", "GIT_AUTHOR_IDENT"))?.[1] ?? "";
  const range = `refs/remotes/origin/${defaultBranch}..HEAD`;
  const commits = mustGit(root, "log", "--no-show-signature", "--format=%h%x00%ae%x00%an <%ae>", range).split("\n");
  const others = new Map<string, string[]>();
  for (const commit of commits) {
    const [hash = "", address = "", author = ""] = commit.split("\0");
    if (hash === "" || address.toLowerCase() === own.toLowerCase()) continue;
    others.set(author, [...(others.get(author) ?? []), hash]);
  }
  if (others.size === 0) return null;
  const listed = [...others].map(([author, [last = "", ...more]]) => {
    const beside = more.length === 0 ? "" : ` and ${more.length} more`;
    return `  ${asData(author)}: ${last}${beside}`;
  });
  return (
    `it holds commits of other authors than ${asData(own)}, who commits here:\n${listed.join("\n")}\n` +
    `What others wrote goes out by the person's hand alone: take the change to a branch, have it reviewed there before that branch is pushed, and the person merges it into ${defaultBranch}`
  );
}

function notReady({ root, profile }: Project): string | null {
  const { defaultBranch } = profile;
  const branch = git(root, "branch", "--show-current") ?? "";
  if (branch !== defaultBranch)
    return `a change is published from ${defaultBranch}, and this is ${branch === "" ? "no branch" : shownBranch(branch)}`;
  const uncommitted = mustGit(root, "status", "--porcelain");
  if (uncommitted !== "") return `there are changes that are not committed:\n${uncommitted}`;
  // What git says of a fetch that failed is not shown: it may hold the address of origin, credentials and all.
  if (!askingOrigin(root, ["fetch", "--quiet", "origin", defaultBranch]).ok)
    return `origin did not answer for ${defaultBranch}, so what is there is not known. Where it is only slow, the person runs \`git fetch origin\` by hand, which has no limit of time`;
  const behind = followOut(root, defaultBranch);
  if (behind !== null) return behind;
  if (!tryGit(root, "merge-base", "--is-ancestor", `refs/remotes/origin/${defaultBranch}`, "HEAD").ok)
    return `origin/${defaultBranch} holds commits that are not here: bring them in with a merge, and have the change reviewed again`;
  return byOthers(root, defaultBranch);
}

/** The commands run in this folder, and so only where it holds the published commit, `out`, and nothing else. */
function runAfter(project: Project, out: string, log: Log): void {
  const { root } = project;
  const { publish: commands } = settingsOf(project);
  if (commands.length === 0) return;
  if (mustGit(root, "rev-parse", "HEAD") !== out || mustGit(root, "status", "--porcelain") !== "")
    throw new Error(
      `the change is published, and the commands of \`publish\` did not run: this folder holds something else than ${out.slice(0, 7)}, which went out. Once it holds that commit alone, or the next change goes out, \`honsha publish\` runs them`,
    );
  const folder = stateFolder(root);
  mkdirSync(folder, { recursive: true });
  const logFile = join(folder, "publish.log");
  rmSync(logFile, { force: true });
  for (const command of commands) {
    const ended = runInShell(root, command, logFile);
    if (ended.status === 0) {
      log(`ran      ${command}`);
      continue;
    }
    const why = ended.status === null ? ended.why : `it ended with status ${ended.status}`;
    const printed =
      ended.status === null && !ended.started ? "" : `\n${readFileSync(logFile, "utf8").trimEnd().slice(-2000)}`;
    throw new Error(
      `the change is published, and ${asCode(command)} did not do its part: ${why}. Tell the person${printed}`,
    );
  }
}

/** Only a test gives `waiting`. */
export function publish(folder: string, log: Log, waiting?: Waiting): void {
  const started = Date.now();
  const project = projectAt(folder);
  const { root, profile } = project;
  const modules = modulesOn(profile);
  const kept = modules.find(({ unpublished }) => unpublished !== undefined);
  if (kept !== undefined)
    throw new Error(`nothing is published from here: by the module \`${kept.name}\`, ${kept.unpublished}`);
  // A hook of a module that the project turned off since this session started would refuse the push.
  dropHooksOff(project);
  const stopped = "the change cannot be published yet";
  const why = notReady(project);
  if (why !== null) throw new Error(`${stopped}: ${why}`);
  const head = mustGit(root, "rev-parse", "HEAD");
  if (head === mustGit(root, "rev-parse", `refs/remotes/origin/${profile.defaultBranch}`)) {
    // A run that was cut short after its push, or whose commands failed, goes on from there.
    log(`${profile.defaultBranch} is published already, on ${head.slice(0, 7)}`);
    dropPassing(root, log);
    return runAfter(project, head, log);
  }
  const keeper = keeperOf(project);
  const asked = askedOf(project, log);
  const title = titleOf(asked.sections);
  const open = keeper.open(project);
  const verdicts = modules.flatMap(({ verdict }) => (verdict === undefined ? [] : [verdict(project, asked)]));
  const endings = modules.flatMap(({ ending }) =>
    ending === undefined || open === null ? [] : [ending(project, open)],
  );
  const problems = verdicts.flatMap((each) => each.problems);
  if (problems.length > 0) throw new Error(`${stopped}:\n${problems.join("\n")}`);
  const { proves } = mustPassGates(project, asked.change, "end", stopped, log);
  for (const { keep } of verdicts) keep();
  if (mustGit(root, "rev-parse", "HEAD") !== head || mustGit(root, "status", "--porcelain") !== "")
    throw new Error(`${stopped}: the folder changed while the checks ran, so they say nothing of ${head.slice(0, 7)}`);

  // On the base that the change was judged from, and not on what origin may hold by now: the judged files on top of a
  // newer commit would undo it.
  const count = mustGit(root, "rev-list", "--count", `${asked.change.base}..${head}`);
  const out = joined(root, asked.change.base, head, title);
  const onHost = mustPassOnHost(project, out, log, waiting);
  const push = askingOrigin(root, ["push", "origin", `${out}:refs/heads/${profile.defaultBranch}`]);
  if (!push.ok)
    throw new Error(
      `the push failed, and nothing here has changed. Run this again once the way is clear:\n${withoutCredentials(push.output)}`,
    );
  const from = count === "1" ? "" : `: ${count} commits joined into one`;
  log(`pushed   ${profile.defaultBranch}, on ${out.slice(0, 7)}${from}`);
  dropPassing(root, log);
  // Timed before the commands of `publish`: what they take is the project's, and one that fails ends this run.
  const change = asked.change.name;
  const rounds = readRounds(root, change).length;
  keepTime(root, { what: "publish", change, rounds, took: Date.now() - started }, log);
  const behind = followOut(root, profile.defaultBranch);
  if (behind !== null) log(`behind   ${behind}`);
  log("");
  for (const lines of [...endings, ...verdicts.map((each) => each.tell)].filter((each) => each.length > 0)) {
    for (const line of lines) log(line);
    log("");
  }
  log("Tell the person what was published, and what was verified of it:");
  for (const proof of [...proves, ...onHost, ...verdicts.flatMap((each) => each.unproved)]) log(`- ${proof}`);
  // Last, since a command that fails ends this run, and no later one says what was verified.
  runAfter(project, out, log);
}
