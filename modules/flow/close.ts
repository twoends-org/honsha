// `honsha work check`, `honsha work close` and `honsha work reopen`: how a work ends. The check passes it through its
// gates; the close records what they proved and pushes the branch.

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { checkedOn, forgetChecked, markChecked } from "./checked.ts";
import { dayOf } from "../../base/days.ts";
import { mustPassGates } from "../../base/gates.ts";
import { askingOrigin, mustGit, tryGit, withoutCredentials } from "../../base/git.ts";
import { hostOf } from "../../base/host.ts";
import type { Asked, Verdict } from "../../base/module.ts";
import { type Log, type Project, projectAt, stateFolder } from "../../base/project.ts";
import { askReaders, heldBecause, keptReaders, readersFor } from "../../base/readers.ts";
import { modulesOn } from "../../base/registry.ts";
import { FOLLOW } from "./module.ts";
import { closedByCommand, forgetClose, recordClose } from "./closed.ts";
import { currentWork, type CurrentWork } from "./current.ts";
import { askedOf, openOf } from "./keeper.ts";
import { awaitMerge } from "./published.ts";
import {
  closeWork,
  isClosed,
  momentOf,
  parseWork,
  pullRequestText,
  reopenWork,
  replaceSection,
  workProblems,
} from "./work-file.ts";
import { slashes } from "../../base/text.ts";

interface Examined {
  asked: Asked;
  verdicts: Verdict[];
  /** Groups of lines that the session has to tell the person. */
  tell: string[][];
}

/**
 * Throws where something is missing for the work to be closed, once each thing is logged. It asks only what takes no
 * time: the gates come after it.
 */
function examine(project: Project, work: CurrentWork, log: Log): Examined {
  const { root, profile } = project;
  const modules = modulesOn(profile);
  const asked = askedOf(project, log);
  const change = openOf(work);
  const verdicts = modules.flatMap(({ verdict }) => (verdict === undefined ? [] : [verdict(project, asked)]));
  const endings = modules.flatMap(({ ending }) => (ending === undefined ? [] : [ending(project, change)]));
  const uncommitted = mustGit(root, "status", "--porcelain");
  const problems = [
    ...workProblems(work.text).map((problem) => `${work.path}: ${problem}`),
    ...(uncommitted === "" ? [] : [`there are changes that are not committed:\n${uncommitted}`]),
    ...verdicts.flatMap((each) => each.problems),
  ];
  if (problems.length > 0) {
    for (const problem of problems) log(`missing  ${problem}`);
    throw new Error(
      `the work cannot be closed yet: ${problems.length} thing${problems.length === 1 ? "" : "s"} missing`,
    );
  }
  const tell = [...endings, ...verdicts.map((each) => each.tell)];
  return { asked, verdicts, tell: tell.filter((lines) => lines.length > 0) };
}

const STOPPED = "the work cannot be closed yet";

const CHANGED = "What the work asks has changed since its plan was approved";

/**
 * Throws unless the close itself left the file closed and nothing but that file was committed since: the author can
 * write the status by hand, and nobody checked a later commit.
 */
function heldClosed(root: string, work: CurrentWork): void {
  const verified = closedByCommand(root, work.name, work.text);
  if (verified === null) {
    throw new Error(
      `${work.path} says that the work is closed, and \`honsha work close\` did not write it so in this folder: a status is not set by hand, ` +
        "nor a closed work's file changed. Where you changed it, set it back with `honsha work reopen` and finish as the skill says, " +
        "on the person's word; where the work was closed in another folder or on another machine, tell the person",
    );
  }
  if (!tryGit(root, "merge-base", "--is-ancestor", verified, "HEAD").ok) {
    throw new Error(
      `the commit that the close of ${work.name} verified, ${verified.slice(0, 7)}, is not in this branch's history any more, so the close is ` +
        "not taken up again. Open the work again with `honsha work reopen`, and finish as the skill says, on the person's word",
    );
  }
  // A commit that a later one took back is still in the history that the push sends. Without `--full-history` git would
  // leave out those that a merge brings in.
  const file = slashes(work.path);
  const after = mustGit(root, "log", "--full-history", "--format=%H", `${verified}..HEAD`, "--", `:(exclude)${file}`);
  if (after !== "") {
    throw new Error(
      `commits were made after the close of ${work.name} verified it, on ${verified.slice(0, 7)}: nobody checked them, and the close is not ` +
        "taken up again over them. Open the work again with `honsha work reopen`, and finish as the skill says, on the person's word",
    );
  }
}

interface Found {
  readForSecrets: boolean;
  closeWritesFindings: boolean;
}

/** The scan reads the work's commits, and the push sends those of a default branch that is ahead of origin's too. */
const pushesMore = (root: string, base: string): boolean =>
  mustGit(root, "rev-list", "--max-count=1", base, "--not", "--remotes=origin") !== "";

/**
 * The push may show a hole before those who use the project have the correction. The host is asked who can read the
 * repository, as the profile, and a round of the review, may be older than the day it was made public.
 */
function waitsFor(project: Project, found: Found, ask: typeof askReaders): { certain: string[]; forSession: string[] } {
  const readers = readersFor(project, ask);
  const because = heldBecause(project.profile.public, readers === undefined ? undefined : keptReaders(readers));
  const certain: string[] = [];
  const forSession = ["the change holds what others wrote, even in part, or answers others' words, such as an issue"];
  if (because === null) return { certain, forSession };
  if (!found.readForSecrets) certain.push(`no scanner read for secrets all the commits that it pushes, and ${because}`);
  if (found.closeWritesFindings)
    certain.push(
      `the close writes in the work's file what the review found of the security, in its words, and ${because}`,
    );
  forSession.push(
    `the change corrects a hole that the default branch has now and that somebody else could use against the project or whoever runs that version, and ${because}. ` +
      "No such hole is one that this work brought in itself, a weak point, one that the person accepted and nothing opened again, or a known vulnerability of a dependency",
    "the work holds what a review or an assessment found of the security, and not its count alone",
  );
  return { certain, forSession };
}

function sayHowItCloses(project: Project, found: Found, ask: typeof askReaders, log: Log): void {
  const atOnce = "run `honsha work close`, then tell the person what changed and how to try it.";
  const onYes = "what changed and how to try it, and stop: run `honsha work close` once they say yes.";
  if (project.profile.provider === "none") {
    log(`The work can be closed: ${atOnce}`);
    log("Their merge is their yes to it.");
    return;
  }
  const { certain, forSession } = waitsFor(project, found, ask);
  if (certain.length > 0) {
    log("The work can be closed, and the close pushes it once the person says yes:");
    for (const line of certain) log(`- ${line}`);
    log("See whether one of these holds too:");
    for (const line of forSession) log(`- ${line}`);
    log(`Tell the person each that holds, or of which you cannot tell, ${onYes}`);
    return;
  }
  log("The work can be closed, and the close pushes it. It waits for the person's yes where one of these holds:");
  for (const line of forSession) log(`- ${line}`);
  log(`Where one holds, or you cannot tell, say which to the person, ${onYes}`);
  log(`Where none holds, ${atOnce}`);
  log("Their merge is their yes to it.");
}

export function workCheck(folder: string, log: Log, ask = askReaders): void {
  const project = projectAt(folder);
  const { root } = project;
  const work = currentWork(root);
  if (isClosed(work.text)) {
    heldClosed(root, work);
    log(`${work.path} is closed already.`);
    return;
  }
  // Before anything is examined: a check that fails leaves nothing of what an earlier one proved.
  forgetChecked(root);
  const { asked, verdicts, tell } = examine(project, work, log);
  const { proves, readForSecrets } = mustPassGates(project, asked.change, "end", STOPPED, log);
  markChecked(root, mustGit(root, "rev-parse", "HEAD"), proves);
  log("");
  for (const line of tell.flatMap((lines) => [...lines, ""])) log(line);
  const { changedSinceApproval } = asked;
  if (changedSinceApproval !== null) {
    log(`${CHANGED}, in commit ${changedSinceApproval.commit}:`);
    for (const line of changedSinceApproval.changes) log(line);
    log("");
  }
  const found = {
    readForSecrets: readForSecrets && !pushesMore(root, asked.change.base),
    closeWritesFindings: verdicts.some(({ confidential }) => confidential),
  };
  sayHowItCloses(project, found, ask, log);
  if (changedSinceApproval !== null) {
    log(
      `What has changed in what the work asks waits for no yes of its own: show the person those lines, as they stand under "${CHANGED}", in the message that says that the change waits for their merge.`,
    );
  }
}

/**
 * Between single quotes, which `sh` and PowerShell both read, since a person may run the line too; a sign that ends
 * them, as a typographic one does in PowerShell, goes between double quotes. PowerShell takes quoted parts that touch
 * as one argument only where it begins outside quotes, so the value has to follow its option's `=`. Windows PowerShell
 * 5.1 may lose a `"` of the value.
 */
function shellQuoted(value: string): string {
  return `'${value.replaceAll(/['\u2018\u2019\u201A\u201B]/g, `'"$&"'`)}'`;
}

/** Gives the file's whole path with forward slashes, which a shell reads on every system. */
function writePullRequest(root: string, work: CurrentWork, text: string): string {
  const file = join(stateFolder(root), "pull-request", `${work.name}.md`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, pullRequestText(text, work.path));
  return slashes(file);
}

/** `body` is the path of the pull request's text, or null where there is no host. */
function nextSteps(project: Project, work: CurrentWork, body: string | null): string[] {
  const { profile } = project;
  const merge = [
    `The person merges ${work.branch} into ${profile.defaultBranch}: you never do.`,
    ...(profile.publish.length === 0
      ? []
      : [
          "Once they merged, run `honsha work clear`: it runs the commands of `publish`, which bring the change to where it is used, and takes away what the work left. The worktree of a session goes at a later one, once that session has ended.",
        ]),
    ...modulesOn(profile).flatMap((module) => module.after?.(project) ?? []),
  ];
  if (body === null) return merge;
  const host = hostOf(profile);
  if (host === null) {
    return [
      `Tell the person to open the pull request on the repository's host, with the text of ${body}; where one is open already, as after a reopen, to give it that text instead.`,
      ...merge,
    ];
  }
  const title = shellQuoted(parseWork(work.text).title);
  const change = {
    root: project.root,
    base: profile.defaultBranch,
    branch: work.branch,
    title,
    file: shellQuoted(body),
  };
  return [
    ...host.propose(change),
    `Once it is open, run \`${FOLLOW}\` in the background, tell the person that the change waits for their merge, and end your turn: that command ends when they merged it, when they closed it, or when a check of it failed, and says what comes next. Until then ask nobody whether it was merged.`,
    ...merge,
  ];
}

export const NOT_READY =
  "no `honsha work check` passed on this commit, so it is not ready to be closed. Run `honsha work check`, and do what " +
  "its last lines say";

export function workClose(folder: string, now: Date, log: Log): void {
  const project = projectAt(folder);
  const { root, profile } = project;
  const work = currentWork(root);

  let text = work.text;
  if (!isClosed(work.text)) {
    const head = mustGit(root, "rev-parse", "HEAD");
    const ready = checkedOn(root, head);
    if (ready === null) throw new Error(NOT_READY);
    const { asked, verdicts } = examine(project, work, log);
    const { changedSinceApproval } = asked;
    const commit = mustGit(root, "rev-parse", "--short", "HEAD");
    const today = dayOf(now);
    const { verified } = ready;
    if (verified.length > 0) log(`passed   the gates of \`honsha work check\` on ${commit}: they are not run again`);
    const sections = (changedSinceApproval?.changes ?? [])
      .filter((line) => !line.startsWith(" "))
      .map((line) => line.slice(0, -1));
    const items = [
      ...(verified.length > 0 ? verified : ["nothing: no module that checks a change is on in this project"]),
      ...(changedSinceApproval === null
        ? []
        : [`changed since the plan was approved, in commit ${changedSinceApproval.commit}: ${sections.join(", ")}`]),
      ...verdicts.flatMap((each) => each.unproved),
    ];
    const verification = [
      ...items.map((item) => `- ${item}`),
      "",
      `Verified on commit ${commit} by \`honsha work check\`, and closed on ${today} by \`honsha work close\`.`,
    ];
    // First: a close that cannot keep them stops before it writes the file or the record, and can run again.
    for (const { keep } of verdicts) keep();
    const record = verdicts.flatMap((each) => each.record);
    const reviewed = replaceSection(
      work.text,
      "### Review",
      record.length > 0 ? record : ["None: the module that reviews a change is off in this project."],
    );
    text = closeWork(reviewed, verification, momentOf(now), ready.ready);
    // Both before the file, so that a close cut short finds what it left, and its merge the commands of `publish`.
    awaitMerge(root, work.name, text);
    recordClose(root, work.name, text, mustGit(root, "rev-parse", "HEAD"));
    writeFileSync(join(root, work.path), text);
    forgetChecked(root);
  } else {
    heldClosed(root, work);
  }
  // A close that was cut short may have left the file closed and not committed. The commit holds that file alone,
  // whatever else was staged meanwhile.
  if (mustGit(root, "status", "--porcelain", "--", work.path) !== "") {
    mustGit(root, "add", "--", work.path);
    mustGit(root, "commit", "--message", `docs(work): close ${work.name}`, "--", work.path);
    log(`closed   ${work.path}`);
  } else {
    log(`${work.path} is closed already.`);
  }

  // Before the push and at each run, so that a close that runs again gives the text of what it committed.
  const body = profile.provider === "none" ? null : writePullRequest(root, work, text);
  if (profile.provider !== "none") {
    const push = askingOrigin(root, ["push", "--set-upstream", "origin", work.branch]);
    if (!push.ok) {
      throw new Error(
        `the work is closed, and its push failed. Run \`honsha work close\` again once this is solved:\n${withoutCredentials(push.output)}`,
      );
    }
    log(`pushed   ${work.branch}`);
  }
  log("");
  for (const line of nextSteps(project, work, body)) log(line);
}

export function workReopen(folder: string, now: Date, log: Log): void {
  const { root } = projectAt(folder);
  const work = currentWork(root);
  if (!isClosed(work.text)) throw new Error(`${work.path} is open already`);
  writeFileSync(join(root, work.path), reopenWork(work.text, momentOf(now)));
  forgetClose(root);
  log(`reopened ${work.path}`);
  log("");
  log(
    "Next: do what the person asked, or correct the check that failed on the host, inside the work's scope, and finish as before.",
  );
}
