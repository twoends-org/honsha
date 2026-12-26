// `honsha work check`, `honsha work close` and `honsha work reopen`: how a work ends. The check says what it lacks and
// passes it through its gates; the close records what was verified and pushes the branch, at once or, where the push shows
// the change to anyone, on the person's yes.

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { checkedOn, forgetChecked, markChecked } from "../../base/checked.ts";
import { dayOf } from "../../base/days.ts";
import { passGates } from "../../base/gates.ts";
import { askingOrigin, mustGit, tryGit, withoutCredentials } from "../../base/git.ts";
import { hostOf } from "../../base/host.ts";
import type { Asked, Verdict } from "../../base/module.ts";
import { type Log, type Project, projectAt, stateFolder } from "../../base/project.ts";
import { askReaders, heldBecause, keptReaders, readersFor } from "../../base/readers.ts";
import { modulesOn } from "../../base/registry.ts";
import { closedByCommand, forgetClose, recordClose } from "./closed.ts";
import { currentWork, type CurrentWork } from "./current.ts";
import { askedOf, openOf } from "./keeper.ts";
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
  /** What each module says of its review. */
  verdicts: Verdict[];
  /** What the modules have the session tell the person, one group of lines each. */
  tell: string[][];
}

/**
 * Says whether the work can be closed, of what takes no time: its file complete, nothing uncommitted, and what the
 * modules ask of a change before it ends, its review passed on this very change among it. The gates come after it, and
 * nothing takes the place of one of them.
 */
function examine(project: Project, work: CurrentWork, log: Log): Examined {
  const { root, profile } = project;
  const modules = modulesOn(profile);
  // Taken once, and handed to everything here that reads the change.
  const asked = askedOf(project, log);
  const change = openOf(work);
  const verdicts = modules.flatMap(({ verdict }) => (verdict === undefined ? [] : [verdict(project, asked)]));
  const endings = modules.flatMap(({ ending }) => (ending === undefined ? [] : [ending(project, change)]));
  const uncommitted = mustGit(root, "status", "--porcelain");
  const problems = [
    ...workProblems(work.text).map((problem) => `${work.path}: ${problem}`),
    ...endings.flatMap((each) => each.problems),
    ...(uncommitted === "" ? [] : [`there are changes that are not committed:\n${uncommitted}`]),
    ...verdicts.flatMap((each) => each.problems),
  ];
  if (problems.length > 0) {
    for (const problem of problems) log(`missing  ${problem}`);
    throw new Error(
      `the work cannot be closed yet: ${problems.length} thing${problems.length === 1 ? "" : "s"} missing`,
    );
  }
  const tell = [...endings.map((each) => each.tell), ...verdicts.map((each) => each.tell)];
  return { asked, verdicts, tell: tell.filter((lines) => lines.length > 0) };
}

/** What stops where a gate fails. */
const STOPPED = "the work cannot be closed yet";

/**
 * A work's file that says `closed` is taken at its word only where the close itself left it so, and where nothing but
 * that file was committed since the commit that the close verified. The status is a line that the author can write,
 * and a commit made after the close is one that nobody checked.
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
  // What would be pushed holds the verified commit: a branch set back to before it is not what was checked.
  if (!tryGit(root, "merge-base", "--is-ancestor", verified, "HEAD").ok) {
    throw new Error(
      `the commit that the close of ${work.name} verified, ${verified.slice(0, 7)}, is not in this branch's history any more, so the close is ` +
        "not taken up again. Open the work again with `honsha work reopen`, and finish as the skill says, on the person's word",
    );
  }
  // The commits and not what they leave: one that another took back is still in the history that the push sends, and
  // so is one that a merge brings in, which git's shorter history would leave out.
  const file = slashes(work.path);
  const after = mustGit(root, "log", "--full-history", "--format=%H", `${verified}..HEAD`, "--", `:(exclude)${file}`);
  if (after !== "") {
    throw new Error(
      `commits were made after the close of ${work.name} verified it, on ${verified.slice(0, 7)}: nobody checked them, and the close is not ` +
        "taken up again over them. Open the work again with `honsha work reopen`, and finish as the skill says, on the person's word",
    );
  }
}

/**
 * Why the close waits for the person's yes, or null where it does not. What they decide on is the change, and their merge
 * is that yes; but a push to a repository that anyone can read shows the change before they saw it. The host is asked, as
 * for a finding of the security: the profile may not say that the repository was made public.
 */
function waitsBecause(project: Project, ask: typeof askReaders): string | null {
  if (project.profile.provider === "none") return null;
  const readers = readersFor(project, ask);
  return heldBecause(project.profile.public, readers === undefined ? undefined : keptReaders(readers));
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
  const { asked, tell } = examine(project, work, log);
  const { proves } = passGates(project, asked.change, "end", STOPPED, log);
  // The close takes this commit alone, with what the gates proved on it.
  markChecked(root, mustGit(root, "rev-parse", "HEAD"), proves);
  log("");
  for (const line of tell.flatMap((lines) => [...lines, ""])) log(line);
  // Last before the close's lines, which send the session to "the lines above".
  const { since } = asked;
  if (since !== null) {
    log(`What the work asks has changed since its plan was approved, in commit ${since.commit}:`);
    for (const line of since.changes) log(line);
    log("");
  }
  const because = waitsBecause(project, ask);
  if (because !== null) {
    log(`The work can be closed. Its push would show it: ${because}.`);
    log("Tell the person what changed and how to try it, and stop:");
    log("`honsha work close` is run on their yes.");
  } else {
    log("The work can be closed: run `honsha work close`, then tell the person what changed and how to try it.");
    log("Their merge is their yes to it.");
  }
  if (since !== null) log("Show them the lines above as they are: their approval was of the plan as it stood then.");
}

/**
 * An option's value for a shell, as `sh` and PowerShell both read it: between single quotes, where neither reads a sign
 * of it or runs any of it. A sign that ends them, as a typographic one does too in PowerShell, stands between double
 * quotes: the single ones close before it and open again after it. PowerShell takes quoted parts that touch as one
 * argument only where the argument begins outside quotes, so the value is joined to its option with `=`. A `"` in the
 * value is read as it is, but Windows PowerShell 5.1 may lose it as it starts the program.
 */
function shellQuoted(value: string): string {
  return `'${value.replaceAll(/['\u2018\u2019\u201A\u201B]/g, `'"$&"'`)}'`;
}

/**
 * Writes the text of the work's pull request in the plugin's folder in git's own, from the work's file as it is
 * committed, and gives its whole path with forward slashes, as a shell on every system reads it.
 */
function writePullRequest(root: string, work: CurrentWork, text: string): string {
  const file = join(stateFolder(root), "pull-request", `${work.name}.md`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, pullRequestText(text, work.path));
  return slashes(file);
}

/** What comes after the close: how the change is proposed, with the pull request's text where there is a host. */
function nextSteps(project: Project, work: CurrentWork, body: string | null): string[] {
  const { profile } = project;
  const merge = [
    `The person merges ${work.branch} into ${profile.defaultBranch}: you never do.`,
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
  return [...host.propose(change), ...merge];
}

/** Where no check passed on the commit that would be closed. */
export const NOT_READY =
  "no `honsha work check` passed on this commit, so it is not ready to be closed. Run `honsha work check`, and do what " +
  "its last lines say";

/**
 * It closes the commit that `honsha work check` passed on. It examines the work again, and takes what the check's gates
 * verified on that commit; it runs the gates where they proved nothing there. `now` is when it closes: the work's file gives its moment, and how long the development took up to when that commit became ready.
 */
export function workClose(folder: string, now: Date, log: Log): void {
  const project = projectAt(folder);
  const { root, profile } = project;
  const work = currentWork(root);

  // The work's file as the close leaves it, and as it commits it.
  let text = work.text;
  if (!isClosed(work.text)) {
    const head = mustGit(root, "rev-parse", "HEAD");
    const ready = checkedOn(root, head);
    if (ready === null) throw new Error(NOT_READY);
    const { asked, verdicts } = examine(project, work, log);
    const { since } = asked;
    const commit = mustGit(root, "rev-parse", "--short", "HEAD");
    const today = dayOf(now);
    // Where nothing was proved on this commit, the gates run now.
    const checked = ready.verified.length > 0;
    if (checked) log(`passed   the gates of \`honsha work check\` on ${commit}: they are not run again`);
    const verified = checked ? ready.verified : passGates(project, asked.change, "end", STOPPED, log).proves;
    const sections = (since?.changes ?? []).filter((line) => !line.startsWith(" ")).map((line) => line.slice(0, -1));
    const items = [
      ...(verified.length > 0 ? verified : ["nothing: no module that checks a change is on in this project"]),
      ...(since === null
        ? []
        : [`changed since the plan was approved, in commit ${since.commit}: ${sections.join(", ")}`]),
      ...verdicts.flatMap((each) => each.unproved),
    ];
    const verification = [
      ...items.map((item) => `- ${item}`),
      "",
      checked
        ? `Verified on commit ${commit} by \`honsha work check\`, and closed on ${today} by \`honsha work close\`.`
        : `Verified on commit ${commit}, ${today}, by \`honsha work close\`.`,
    ];
    // Kept before the file is written: a close that cannot keep them stops before the file and the record, and runs again.
    for (const { keep } of verdicts) keep();
    const record = verdicts.flatMap((each) => each.record);
    const reviewed = replaceSection(
      work.text,
      "### Review",
      record.length > 0 ? record : ["None: the module that reviews a change is off in this project."],
    );
    text = closeWork(reviewed, verification, momentOf(now), ready.ready);
    // Written down before the file, so that a close cut short between the two finds what it left.
    recordClose(root, work.name, text, mustGit(root, "rev-parse", "HEAD"));
    writeFileSync(join(root, work.path), text);
    forgetChecked(root);
  } else {
    heldClosed(root, work);
  }
  // A close that was cut short after it wrote the file finds the file closed and not committed: it goes on from there.
  // The commit holds the work's file alone, whatever else was staged meanwhile.
  if (mustGit(root, "status", "--porcelain", "--", work.path) !== "") {
    mustGit(root, "add", "--", work.path);
    mustGit(root, "commit", "--message", `docs(work): close ${work.name}`, "--", work.path);
    log(`closed   ${work.path}`);
  } else {
    log(`${work.path} is closed already.`);
  }

  // Written at each run, before the push: a close that runs again after a failed push, or after a reopen, gives the
  // text of what it committed.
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

/**
 * Opens a closed work again, for what the person asks of it before they merge, at `now`, which its file gives. The next
 * close verifies it anew, and counts the development from here.
 */
export function workReopen(folder: string, now: Date, log: Log): void {
  const { root } = projectAt(folder);
  const work = currentWork(root);
  if (!isClosed(work.text)) throw new Error(`${work.path} is open already`);
  writeFileSync(join(root, work.path), reopenWork(work.text, momentOf(now)));
  forgetClose(root);
  log(`reopened ${work.path}`);
  log("");
  log("Next: do what the person asked, inside the work's scope, and finish as before.");
}
