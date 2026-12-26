// `honsha publish`: a change that was made on the default branch goes out. It is the one way that a session pushes that
// branch, and only where the project keeps no work: what goes out passed its checks and its review on this very commit,
// and goes out as one commit however many it took, under a title that the reviewers read. It takes no option, and there
// is none that lets a change out unread.

import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { runInShell } from "../../base/commands.ts";
import { passGates } from "../../base/gates.ts";
import { askingOrigin, commitTree, git, mustGit, tryGit, withoutCredentials } from "../../base/git.ts";
import { dropHooksOff } from "../../base/git-hooks.ts";
import { keeperOf } from "../../base/keeper.ts";
import { type Log, type Project, projectAt, stateFolder } from "../../base/project.ts";
import { modulesOn } from "../../base/registry.ts";
import { keepTime } from "../../base/times.ts";
import { settingsOf } from "./settings.ts";
import { askedOf } from "./standing.ts";
import { readRounds, titleOf } from "./state.ts";

/** What the last push sent, and the commit that was judged, which the branch here was on then. */
const SENT = { out: "refs/honsha/sent", judged: "refs/honsha/judged" };

/**
 * The commit that a change goes out as: on its base, with the files of the one that was judged, by its tree, under the
 * title that was read. After a push that failed it is the same one again, which origin may be taking still, but
 * where the person signs, since a signature may hold the time that it was made at: git refuses then the second of two.
 */
function joined(root: string, base: string, head: string, title: string): string {
  // Unlike `git commit`, this one does not sign by itself where the person signs their commits.
  const signs = git(root, "config", "--type=bool", "commit.gpgsign") === "true" ? ["--gpg-sign"] : [];
  const out = commitTree(root, head, ...signs, "-p", base, "-m", title, `${head}^{tree}`);
  mustGit(root, "update-ref", SENT.out, out);
  mustGit(root, "update-ref", SENT.judged, head);
  return out;
}

/**
 * Has the default branch here stand on the commit that a push sent, once origin holds it: right after the push, or in the
 * next run where that one did not learn of it. Only from the commit that was judged, so that none is lost: where the
 * branch does not follow, it says what brings it there. Git keeps where the branch was in its reflog.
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

/** Why the folder is not one that a change can be published from, or null. */
function notReady({ root, profile }: Project): string | null {
  const { defaultBranch } = profile;
  const branch = git(root, "branch", "--show-current") ?? "";
  if (branch !== defaultBranch)
    return `a change is published from ${defaultBranch}, and this is ${branch || "no branch"}`;
  const uncommitted = mustGit(root, "status", "--porcelain");
  if (uncommitted !== "") return `there are changes that are not committed:\n${uncommitted}`;
  // What git says of a fetch that failed is not shown: it may hold the address of origin, credentials and all.
  if (!askingOrigin(root, ["fetch", "--quiet", "origin", defaultBranch]).ok)
    return `origin did not answer for ${defaultBranch}, so what is there is not known. Where it is only slow, the person runs \`git fetch origin\` by hand, which has no limit of time`;
  const behind = followOut(root, defaultBranch);
  if (behind !== null) return behind;
  if (!tryGit(root, "merge-base", "--is-ancestor", `refs/remotes/origin/${defaultBranch}`, "HEAD").ok)
    return `origin/${defaultBranch} holds commits that are not here: bring them in with a merge, and have the change reviewed again`;
  return null;
}

/**
 * Runs the commands that bring what was published, the commit `out`, to where it is used. They run in this folder, and
 * so only where it holds that commit and nothing else.
 */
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
      `the change is published, and \`${command}\` did not do its part: ${why}. Tell the person${printed}`,
    );
  }
}

export function publish(folder: string, log: Log): void {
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
  const problems = [...endings, ...verdicts].flatMap((each) => each.problems);
  if (problems.length > 0) throw new Error(`${stopped}:\n${problems.join("\n")}`);
  const { proves } = passGates(project, asked.change, "end", stopped, log);
  for (const { keep } of verdicts) keep();
  // The checks ran in this folder, and took their time: what they passed on is this commit only where nothing moved.
  if (mustGit(root, "rev-parse", "HEAD") !== head || mustGit(root, "status", "--porcelain") !== "")
    throw new Error(`${stopped}: the folder changed while the checks ran, so they say nothing of ${head.slice(0, 7)}`);

  // The commit that was judged, on the base that it was judged from, and not what either branch may have come to hold
  // since: on top of a commit that came to origin meanwhile, the files that were judged would undo it.
  const count = mustGit(root, "rev-list", "--count", `${asked.change.base}..${head}`);
  const out = joined(root, asked.change.base, head, title);
  const push = askingOrigin(root, ["push", "origin", `${out}:refs/heads/${profile.defaultBranch}`]);
  if (!push.ok)
    throw new Error(
      `the push failed, and nothing here has changed. Run this again once the way is clear:\n${withoutCredentials(push.output)}`,
    );
  const from = count === "1" ? "" : `: ${count} commits joined into one`;
  log(`pushed   ${profile.defaultBranch}, on ${out.slice(0, 7)}${from}`);
  // The change is out: what the commands of `publish` take after it is the project's, and one that fails ends this.
  const change = asked.change.name;
  const rounds = readRounds(root, change).length;
  keepTime(root, { what: "publish", change, rounds, took: Date.now() - started }, log);
  const behind = followOut(root, profile.defaultBranch);
  if (behind !== null) log(`behind   ${behind}`);
  log("");
  for (const lines of [...endings, ...verdicts].map((each) => each.tell).filter((each) => each.length > 0)) {
    for (const line of lines) log(line);
    log("");
  }
  log("Tell the person what was published, and what was verified of it:");
  for (const proof of [...proves, ...verdicts.flatMap((each) => each.unproved)]) log(`- ${proof}`);
  // Last, since a command that fails ends this one: the change is out, and what was verified of it is said already.
  runAfter(project, out, log);
}
