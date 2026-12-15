// `honsha work new`, `lane`, `update`, `check`, `close`, `reopen` and `clear`: the steps of a piece of work that need no judgement. A work is one
// file under `docs/work/` and one branch, `work/<the file's name>`, so that each is found from the other.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { dayOf, KIND, KINDS, lastAssessment } from "../lib/assessment.ts";
import { git, hasBranch, mustGit, mustGitNames, tryGit } from "../lib/git.ts";
import { hubHere, isOfHub } from "../lib/hub.ts";
import { HUB_LESSONS, isTopic, LESSONS_FOLDER, mendTopic } from "../lib/lessons.ts";
import { PLUGIN_ROOT, PROFILE_FILE } from "../lib/paths.ts";
import { lastReports } from "../lib/reports.ts";
import {
  answeredOn,
  awaitsWord,
  awaitWord,
  closedByCommand,
  currentWork,
  dropWord,
  forgetAnswer,
  forgetClose,
  projectAt,
  readyAt,
  recordClose,
  refusedRelay,
  sinceApproval,
  stateFolder,
  type CurrentWork,
  type Log,
  type Project,
  type SinceApproval,
  unreadMessages,
  verifiedOn,
  workBase,
} from "../lib/project.ts";
import {
  BRANCH_PREFIX,
  checkSlug,
  closeWork,
  highestNumber,
  isClosed,
  isLane,
  LANES,
  momentOf,
  nameOfBranch,
  NOT_IN_QUICK,
  parseWork,
  pullRequestText,
  raiseLane,
  removeSection,
  renderWork,
  reopenWork,
  replaceSection,
  titleOfSlug,
  WORK_FOLDER,
  workName,
  workProblems,
} from "../lib/work.ts";
import { removeWorktree, type Worktree, worktrees } from "../lib/worktrees.ts";
import { passGates, type Gates } from "./gates.ts";
import { templateDocuments } from "./init.ts";
import { lessonsForWork, lessonsOfWork } from "./lesson.ts";
import { shownName } from "../lib/review.ts";
import { reviewStanding, type ReviewStanding } from "./review.ts";
import { dependenciesVerified, secretsVerified, type Scan } from "./scans.ts";

const TEMPLATE = join(PLUGIN_ROOT, "templates", "work.md");

const named = (file: string): string => file.replace(/\.md$/, "");

/** Where the works' branches are, here and as origin has them: a pattern names the refs below a folder. */
const WORK_REFS = [`refs/heads/${BRANCH_PREFIX}`, `refs/remotes/origin/${BRANCH_PREFIX}`].map((ref) =>
  ref.slice(0, -1),
);

/** The names that works already have, as files here and on the default branch, and as branches here or on a remote. */
function takenNames(root: string, defaultBranch: string): string[] {
  const folder = join(root, WORK_FOLDER);
  const files = existsSync(folder) ? readdirSync(folder).map(named) : [];
  // A folder that starts a work from another branch, as a worktree's, may be behind the default one, which holds the
  // works that were merged: their branches may be gone.
  const merged = (git(root, "ls-tree", "--name-only", `refs/heads/${defaultBranch}`, `${WORK_FOLDER}/`) ?? "")
    .split("\n")
    .map((path) => named(path.slice(WORK_FOLDER.length + 1)));
  const ofWork = new RegExp(`^refs/(?:heads|remotes/[^/]+)/${BRANCH_PREFIX}(.+)$`);
  const branches = (git(root, "for-each-ref", "--format=%(refname)", "refs/heads", "refs/remotes") ?? "")
    .split("\n")
    .map((ref) => ofWork.exec(ref)?.[1] ?? "");
  return [...files, ...merged, ...branches];
}

export interface NewWork {
  slug: string;
  lane: string;
  title?: string;
  /** The number of the entry of the hub's backlog that the work carries out, as the person types it: `12`. */
  backlog?: string;
  /** When the work is opened: its file gives the moment, on this machine's clock. */
  now: Date;
}

/**
 * Brings the default branch here to where the host has it, before a work starts from it: a change that the person
 * merged on the host is otherwise missing from the work, and comes back as a conflict. The branch only follows the
 * person's own merge; where it cannot, the person sorts it out.
 */
function catchUp(root: string, { defaultBranch, provider }: Project["profile"], log: Log): void {
  if (provider === "none") return;
  const remote = `origin/${defaultBranch}`;
  if (!tryGit(root, "fetch", "--quiet", "origin", defaultBranch).ok)
    log(`warning  origin did not answer, so ${defaultBranch} may be behind it`);
  const local = `refs/heads/${defaultBranch}`;
  const behind = Number(git(root, "rev-list", "--count", `${local}..refs/remotes/${remote}`) ?? 0);
  if (behind === 0) return;
  // The branch moves in the folder that has it taken out, which is this one or another worktree's: its files follow
  // it there. Where no folder has it, its name alone moves. Either way it only goes forward.
  const folder = folderOf(root, local);
  const followed =
    folder === null
      ? tryGit(root, "fetch", "--quiet", ".", `refs/remotes/${remote}:${local}`)
      : tryGit(folder, "merge", "--ff-only", `refs/remotes/${remote}`);
  if (!followed.ok) {
    throw new Error(
      `${defaultBranch} is ${behind} commit${behind === 1 ? "" : "s"} behind ${remote} and cannot simply follow it${folder === null ? "" : `, in ${folder}`}: tell the person, who brings the two together`,
    );
  }
  log(`updated  ${defaultBranch} to ${remote}`);
}

/** The folder, this one or another worktree's, that has a branch taken out, or null where none has. */
function folderOf(root: string, ref: string): string | null {
  return worktrees(root)?.find((tree) => tree.branch === ref)?.folder ?? null;
}

/**
 * Clears what merged works left here: a merged work's worktree, its branch, and origin's ref of it. A work is merged
 * where the default branch holds its file and the whole of its branch, so that nothing of it is lost; one whose file
 * it holds and whose commits it lacks, as after a squash, is named and left. A work's worktree is the one that has its
 * branch taken out, or, where none has, the one on no branch at the branch's tip, as archiving the work's session
 * leaves it: the tip is the work's own commit, where any older one could be a worktree that a person keeps to look at
 * the past. Where two stand there, or the default branch does too, which is the work's is not known. The branch goes
 * only after its worktree, so that a worktree that stays is found again by it. What cannot be cleared is a line
 * `left`, with the reason, and stops nothing. Gives the count of the lines written.
 */
function clearMerged(root: string, defaultBranch: string, log: Log): number {
  let lines = 0;
  const say = (line: string): void => {
    lines += 1;
    log(line);
  };
  const local = `refs/heads/${defaultBranch}`;
  const tip = git(root, "rev-parse", "--verify", "--quiet", local);
  const files = git(root, "ls-tree", "-z", "--name-only", local, `${WORK_FOLDER}/`);
  const trees = worktrees(root);
  // The works' branches here and origin's refs of them, which the default branch holds whole, or does not.
  const ofWorks = (which: "--merged" | "--no-merged") =>
    git(root, "for-each-ref", `${which}=${local}`, "--format=%(refname)%00%(objectname)", ...WORK_REFS);
  const merged = ofWorks("--merged");
  const notMerged = ofWorks("--no-merged");
  if (tip === null || files === null || trees === null || merged === null || notMerged === null) {
    say(`left     what merged works left: git could not read ${defaultBranch}, the works' branches or the worktrees`);
    return lines;
  }
  // The worktrees on no branch, but the main folder, by the commit that they stand on.
  const loose = new Map<string, Worktree[]>();
  for (const tree of trees) {
    if (tree.main || tree.branch !== null || tree.head === null) continue;
    loose.set(tree.head, [...(loose.get(tree.head) ?? []), tree]);
  }
  const done = new Set(
    files
      .split("\0")
      .filter((path) => path.endsWith(".md"))
      .map((path) => named(path.slice(WORK_FOLDER.length + 1))),
  );
  const refs = (listed: string) =>
    listed
      .split("\n")
      .filter((line) => line !== "")
      .map((line) => {
        const [ref = "", commit = ""] = line.split("\0");
        const branch = ref.replace(/^refs\/(?:heads|remotes\/origin)\//, "");
        const name = nameOfBranch(branch);
        return { ref, commit, branch, done: name !== null && done.has(name), own: ref.startsWith("refs/heads/") };
      })
      .filter((each) => each.done);

  for (const { ref, branch, own } of refs(notMerged)) {
    if (!own) continue;
    const ahead = Number(git(root, "rev-list", "--count", `${local}..${ref}`) ?? 0);
    say(
      `left     ${branch}: its work is merged, and it holds ${ahead} commit${ahead === 1 ? "" : "s"} that ${defaultBranch} lacks`,
    );
  }
  for (const { ref, commit, branch, own } of refs(merged)) {
    if (!own) {
      const deleted = tryGit(root, "update-ref", "-d", ref, commit);
      say(
        deleted.ok
          ? `cleared  origin/${branch}, which ${defaultBranch} holds`
          : `left     origin/${branch}: ${deleted.output}`,
      );
      continue;
    }
    const onIt = trees.find((each) => each.branch === ref);
    const atTip = onIt === undefined ? (loose.get(commit) ?? []) : [];
    // Those at the tip are this work's to judge alone, whether they go or stay: another branch at the same commit is
    // then cleared as where none stands, and this one, kept with what stays, finds it again.
    if (onIt === undefined) loose.delete(commit);
    if (atTip.length > 1 || (atTip.length === 1 && commit === tip)) {
      const why =
        atTip.length > 1
          ? "another worktree on no branch stands at that commit too, so which is the work's is not known"
          : `${defaultBranch} stands at that commit too, as where a work is opened`;
      for (const tree of atTip) {
        say(`left     the worktree ${tree.folder}, on no branch at the tip of ${branch}: ${why}`);
      }
      continue;
    }
    const tree = onIt ?? atTip[0];
    if (tree !== undefined) {
      const label = `the worktree ${tree.folder}, of ${branch}${onIt === undefined ? ", on no branch at its tip" : ""}`;
      const reason = removeWorktree(root, tree);
      if (reason !== null) {
        say(`left     ${label}: ${reason}`);
        continue;
      }
      say(`cleared  ${label}`);
    }
    // The plugin read in this run that the default branch holds the whole branch; git refuses one taken out anywhere.
    const deleted = tryGit(root, "branch", "--quiet", "-D", branch);
    say(deleted.ok ? `cleared  ${branch}, which ${defaultBranch} holds` : `left     ${branch}: ${deleted.output}`);
  }
  return lines;
}

/**
 * Deletes the branch that a work started from, where it held nothing of its own and follows no other, as a new
 * worktree's does: the work has left it, and it held nothing that the default branch lacks.
 */
function dropStart(root: string, branch: string, log: Log): void {
  if (git(root, "for-each-ref", "--format=%(upstream)", `refs/heads/${branch}`) !== "") return;
  const deleted = tryGit(root, "branch", "--quiet", "--delete", branch);
  log(
    deleted.ok
      ? `cleared  ${branch}, which the work started from and which held nothing of its own`
      : `left     ${branch}, which the work started from: ${deleted.output}`,
  );
}

/** What a session does where a work cannot start, in a folder that may be a worktree. */
function startFrom(defaultBranch: string): string {
  return `switch to ${defaultBranch} first, or, where another folder has it, to its commit: \`git switch --detach ${defaultBranch}\``;
}

export function workNew(folder: string, { slug, lane, title, backlog, now }: NewWork, log: Log): void {
  const { root, profile } = projectAt(folder);
  checkSlug(slug);
  if (!isLane(lane)) throw new Error(`the lane must be ${LANES.join(", ")}: it is "${lane}"`);
  if (backlog !== undefined && !/^\d+$/.test(backlog)) {
    throw new Error(`--backlog takes the number of an entry of the hub's backlog, such as 12: it is "${backlog}"`);
  }
  if (git(root, "rev-parse", "--verify", "--quiet", "HEAD") === null) {
    throw new Error(`the repository has no commit yet: make the first one on ${profile.defaultBranch}`);
  }
  if (!hasBranch(root, profile.defaultBranch)) {
    throw new Error(
      `\`${profile.defaultBranch}\`, the default branch that ${PROFILE_FILE} names, is not a branch of this repository: the person corrects \`defaultBranch\` there`,
    );
  }
  // A work starts at the default branch's commit: from that branch, or from one that holds nothing of its own, as
  // the branch of a new worktree does, where the default one cannot be taken out since another folder has it.
  const { defaultBranch } = profile;
  const current = git(root, "branch", "--show-current") ?? "";
  const elsewhere = current !== defaultBranch;
  const local = `refs/heads/${defaultBranch}`;
  if (elsewhere && (nameOfBranch(current) !== null || git(root, "rev-parse", "--verify", "--quiet", local) === null)) {
    throw new Error(
      `a work starts from ${defaultBranch}, and this is ${current || "no branch"}: ${startFrom(defaultBranch)}`,
    );
  }
  catchUp(root, profile, log);
  const own = elsewhere ? Number(mustGit(root, "rev-list", "--count", `${local}..HEAD`)) : 0;
  if (own > 0) {
    throw new Error(
      `a work starts from ${defaultBranch}, and this is ${current || "no branch"}, with ${own} commit${own === 1 ? "" : "s"} that ${defaultBranch} lacks: ${startFrom(defaultBranch)}`,
    );
  }

  const name = workName(highestNumber(takenNames(root, defaultBranch)) + 1, slug);
  const branch = `${BRANCH_PREFIX}${name}`;
  const path = `${WORK_FOLDER}/${name}.md`;
  let text = renderWork(readFileSync(TEMPLATE, "utf8"), {
    number: name.slice(0, name.indexOf("-")),
    title: title?.trim() || titleOfSlug(slug),
    lane,
    branch,
    opened: momentOf(now),
  });
  if (lane === "quick") for (const section of NOT_IN_QUICK) text = removeSection(text, `## ${section}`);
  // The work's trace of the entry: the hub reads no work, and the plugin reads nothing of the hub for it.
  if (backlog !== undefined) {
    text = text.replace(/^- Branch: .*$/m, (entry) => `${entry}\n- Backlog: ${backlog.padStart(4, "0")}`);
  }

  mustGit(root, "switch", "--create", branch, ...(elsewhere ? [local] : []));
  mkdirSync(join(root, WORK_FOLDER), { recursive: true });
  writeFileSync(join(root, path), text);
  log(`created  ${path}`);
  log(`switched to ${branch}`);
  if (elsewhere && current !== "") dropStart(root, current, log);
  clearMerged(root, defaultBranch, log);
  const lessons = lessonsForWork(root, `${slug} ${title ?? ""}`);
  if (lessons.length > 0) log("");
  for (const line of lessons) log(line);
  log("");
  log(
    lane === "quick"
      ? "Next: write the person's request under Intent, then do the work."
      : "Next: fill Intent, Scope, Acceptance criteria and Plan in, then stop for the person's approval of the plan.",
  );
}

/**
 * `honsha work lane <lane>`: the current work takes a larger lane, as it does when a case of that lane appears in it.
 * A work that was quick gains the sections that its file lacks, and its plan then waits for the person's approval as
 * any other does: the edit gate reads the same file.
 */
export function workLane(folder: string, lane: string, log: Log): void {
  const { root } = projectAt(folder);
  const work = currentWork(root);
  if (!isLane(lane)) throw new Error(`the lane must be ${LANES.join(", ")}: it is "${lane}"`);
  if (isClosed(work.text)) throw new Error(`${work.path} is closed: \`honsha work reopen\` comes first`);
  const was = parseWork(work.text).header.get("Lane") ?? "";
  writeFileSync(join(root, work.path), raiseLane(work.text, lane, readFileSync(TEMPLATE, "utf8")));
  log(`raised   ${work.path}: ${was} to ${lane}`);
  log("");
  log("Next: say why under Deviations.");
  if (was === "quick") {
    log("Fill Scope, Acceptance criteria and Plan in, then stop for the person's approval of the plan: until then");
    log("only the work's file may be edited.");
  } else {
    log("Bring the plan to what the planned lane asks; a plan that changes is approved again. The review now reads");
    log("the change for security too.");
  }
}

interface Examined {
  /** The commit that the work's branch starts from, as `workBase` gives it: the gates read the change from it. */
  base: string;
  review: ReviewStanding;
  /** What the work asks now and did not when its plan was approved: the person is shown it before they say yes. */
  changed: SinceApproval | null;
}

/**
 * Says whether the work can be closed, of what takes no time: its file complete, the project's documents written,
 * nothing uncommitted, its review passed on this very change. The gates come after it, and nothing takes the place of
 * one of them.
 */
function examine(project: Project, work: CurrentWork, log: Log): Examined {
  const { root, profile } = project;
  // Taken once, and handed to everything here that reads the change.
  const base = workBase(root, profile.defaultBranch);
  if (base.line !== null) log(base.line);
  const lane = parseWork(work.text).header.get("Lane") ?? "";
  const review = reviewStanding(project, work.name, lane, mustGit(root, "rev-parse", "HEAD"), base.commit);
  const problems = workProblems(work.text).map((problem) => `${work.path}: ${problem}`);
  for (const document of templateDocuments(root)) {
    problems.push(
      `${document} is still its template: write what holds of this project, and delete the note that opens it`,
    );
  }
  const uncommitted = mustGit(root, "status", "--porcelain");
  if (uncommitted !== "") problems.push(`there are changes that are not committed:\n${uncommitted}`);
  problems.push(...review.problems);
  // Where there is no base, the review's standing lists it among the problems.
  if (problems.length > 0 || base.commit === null) {
    for (const problem of problems) log(`missing  ${problem}`);
    throw new Error(
      `the work cannot be closed yet: ${problems.length} thing${problems.length === 1 ? "" : "s"} missing`,
    );
  }
  return { base: base.commit, review, changed: sinceApproval(root, base.commit, work) };
}

/**
 * What the gates verified on a commit, as the lines of the work's `Verification`: the check writes them down with the
 * commit that waits for the person's word, and the close writes them in the work's file.
 */
function verifiedLines({ run, secrets, dependencies, coverage }: Gates): string[] {
  return [
    ...run.results.map((result) => `- \`${result.command}\`: passed`),
    secretsVerified(secrets),
    ...(dependencies === null ? [] : [dependenciesVerified(dependencies)]),
    ...(coverage === null ? [] : [coverage.verified]),
  ];
}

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
  const file = work.path.replaceAll("\\", "/");
  const after = mustGit(
    root,
    "log",
    "--full-history",
    "--format=%H",
    `${verified}..HEAD`,
    "--",
    ":/",
    `:(exclude)${file}`,
  );
  if (after !== "") {
    throw new Error(
      `commits were made after the close of ${work.name} verified it, on ${verified.slice(0, 7)}: nobody checked them, and the close is not ` +
        "taken up again over them. Open the work again with `honsha work reopen`, and finish as the skill says, on the person's word",
    );
  }
}

export function workCheck(folder: string, log: Log, scan?: Scan): void {
  const project = projectAt(folder);
  const work = currentWork(project.root);
  if (isClosed(work.text)) {
    heldClosed(project.root, work);
    log(`${work.path} is closed already.`);
    return;
  }
  // Before anything is examined: a check that fails leaves no word to wait for, nor what an earlier one verified.
  dropWord(project.root);
  const { base, changed } = examine(project, work, log);
  const gates = passGates(project, "close", { work: work.name, base }, log, scan);
  // The person's next message is their word on this commit, and the close runs on that alone, with what the gates
  // verified on it.
  awaitWord(project.root, mustGit(project.root, "rev-parse", "HEAD"), verifiedLines(gates));
  log("");
  const lessons = lessonsOfWork(project.root, work.name);
  for (const line of lessons) log(line);
  if (lessons.length > 0) log("");
  // Last before the close's lines, which send the session to "the lines above".
  if (changed !== null) {
    log(`What the work asks has changed since its plan was approved, in commit ${changed.commit}:`);
    for (const line of changed.changes) log(line);
    log("");
  }
  log("The work can be closed. Show the person what changed and how to try it, and stop for their word:");
  log("`honsha work close` is run on their yes.");
  if (changed !== null) log("Show them the lines above as they are: their approval was of the plan as it stood then.");
}

/**
 * What comes after a close where the project was never assessed, as it is when it has just joined: the first
 * assessment, which needs no asking. It starts from the default branch, so it waits for the person's merge.
 */
function firstAssessment({ root, profile }: Project): string[] {
  const reports = lastReports(root, profile.defaultBranch);
  const never = KINDS.filter((kind) => {
    const report = reports[kind];
    return report === null || lastAssessment(report) === null;
  });
  if (never.length === 0) return [];
  return [
    `The project was never assessed for ${never.map((kind) => KIND[kind].what).join(" and for ")}. Tell the person that this comes next: when`,
    `they say that the work is merged, and unless they say no, switch to ${profile.defaultBranch}, or to its commit where another folder has it`,
    `(\`git switch --detach ${profile.defaultBranch}\`), and follow the skill \`honsha:assessment\`.`,
  ];
}

/**
 * A word for a shell, between single quotes, where it reads none of its signs and runs none of it. The sign that ends
 * them is written as two: PowerShell reads the two as one, and `sh` leaves it out. PowerShell ends them at a
 * typographic one too.
 */
function shellQuoted(word: string): string {
  return `'${word.replaceAll(/['\u2018\u2019\u201A\u201B]/g, "''")}'`;
}

/**
 * Writes the text of the work's pull request in the plugin's folder in git's own, from the work's file as it is
 * committed, and gives its whole path with forward slashes, as a shell on every system reads it.
 */
function writePullRequest(root: string, work: CurrentWork, text: string): string {
  const file = join(stateFolder(root), "pull-request", `${work.name}.md`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, pullRequestText(text, work.path));
  return file.replaceAll("\\", "/");
}

/** What comes after the close: how the change is proposed, with the pull request's text where there is a host. */
function nextSteps(project: Project, work: CurrentWork, body: string | null): string[] {
  const { profile } = project;
  const merge = [
    `The person merges ${work.branch} into ${profile.defaultBranch}: you never do.`,
    ...firstAssessment(project),
  ];
  if (body === null) return merge;
  if (profile.provider === "other") {
    return [
      `Open the merge request on the repository's host with the text of ${body}; where one is open already, as after a reopen, give it that text instead.`,
      ...merge,
    ];
  }
  const title = shellQuoted(parseWork(work.text).title);
  const file = shellQuoted(body);
  return [
    "Open the pull request:",
    `  gh pr create --base ${profile.defaultBranch} --head ${work.branch} --title ${title} --body-file ${file}`,
    "Where the branch's pull request is open already, as after a reopen, give it the new text instead:",
    `  gh pr edit ${work.branch} --title ${title} --body-file ${file}`,
    ...merge,
  ];
}

const WAITS =
  "the close waits for the person: they have not written since this commit was ready for them. Run " +
  "`honsha work check`, tell them what it says to tell, and stop: `honsha work close` runs after their answer";

/** Where messages came after the commit was ready, and the transcript does not say who wrote them. */
function unread(count: number): string {
  const messages = count === 1 ? "the message that came" : `the ${count} messages that came`;
  const them = count === 1 ? "it is" : "none is";
  const their = count === 1 ? "their message" : "their messages";
  return (
    `the close waits for the person: the session's transcript does not say who wrote ${messages} after this commit ` +
    `was ready, so ${them} not taken for theirs. Run \`honsha work close\` again in a moment: where it says this ` +
    `again, tell the person that the plugin cannot read who wrote ${their} in this session, and stop`
  );
}

/** Where the last message that relayed the person's word from another session after the commit was ready is not theirs. */
function refusedWord(why: string): string {
  return (
    `the close waits for the person: a message of another session relays their word, and it is not taken for theirs: ${why}. ` +
    "Tell that session so, which tells the person, and stop: `honsha work close` runs after their answer"
  );
}

/**
 * It closes on the person's word alone: a commit that was ready for them, by `honsha work check` or by the record of
 * an assessment, and that they answered after. It examines the work again, and takes what the check's gates verified
 * on that commit; it runs the gates where none ran there, as after the record of an assessment. `now` is when it
 * closes: the work's file gives its moment, and how long the development took up to when that commit became ready.
 */
export function workClose(folder: string, now: Date, log: Log, scan?: Scan): void {
  const project = projectAt(folder);
  const { root, profile } = project;
  const work = currentWork(root);

  // The work's file as the close leaves it, and as it commits it.
  let text = work.text;
  if (!isClosed(work.text)) {
    const head = mustGit(root, "rev-parse", "HEAD");
    if (!answeredOn(root, head)) {
      // Messages that the transcript does not tell of, and a relay that was refused, are named only where this commit
      // was ready: else it is not yet.
      const ready = awaitsWord(root, head);
      const count = ready ? unreadMessages(root) : 0;
      const refused = ready ? refusedRelay(root) : null;
      throw new Error(count > 0 ? unread(count) : refused !== null ? refusedWord(refused) : WAITS);
    }
    const { base, review, changed } = examine(project, work, log);
    const commit = mustGit(root, "rev-parse", "--short", "HEAD");
    const today = dayOf(now);
    // What the check's gates verified on the commit that the person answered on, which is this one. Where they
    // verified nothing there, as where the record of an assessment made it ready, the gates run now.
    const checked = verifiedOn(root, head);
    if (checked.length > 0) log(`passed   the gates of \`honsha work check\` on ${commit}: they are not run again`);
    const verified =
      checked.length > 0 ? checked : verifiedLines(passGates(project, "close", { work: work.name, base }, log, scan));
    const sections = (changed?.changes ?? []).filter((line) => !line.startsWith(" ")).map((line) => line.slice(0, -1));
    const verification = [
      ...verified,
      ...(changed === null
        ? []
        : [`- changed since the plan was approved, in commit ${changed.commit}: ${sections.join(", ")}`]),
      "",
      checked.length > 0
        ? `Verified on commit ${commit} by \`honsha work check\`, and closed on ${today} by \`honsha work close\`.`
        : `Verified on commit ${commit}, ${today}, by \`honsha work close\`.`,
    ];
    const reviewed = replaceSection(work.text, "### Review", review.section);
    text = closeWork(reviewed, verification, momentOf(now), readyAt(root, head));
    // Written down before the file, so that a close cut short between the two finds what it left.
    recordClose(root, work.name, text, mustGit(root, "rev-parse", "HEAD"));
    writeFileSync(join(root, work.path), text);
    forgetAnswer(root);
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
    const push = tryGit(root, "push", "--set-upstream", "origin", work.branch);
    if (!push.ok) {
      throw new Error(
        `the work is closed, and its push failed. Run \`honsha work close\` again once this is solved:\n${push.output}`,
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
  log("Next: do what the person asked, inside the work's scope, and finish as before: check, their word, close.");
}

/**
 * `honsha work clear`: brings the default branch to where the host has it, and clears what merged works left here.
 * It is run from a folder other than a merged work's worktree, once the session that worked there is archived, which
 * may leave the worktree on no branch: a folder that a program stands in cannot be removed on Windows, and the one
 * that runs the command never is.
 */
export function workClear(folder: string, log: Log): void {
  const { root, profile } = projectAt(folder);
  if (git(root, "rev-parse", "--verify", "--quiet", `refs/heads/${profile.defaultBranch}`) === null) {
    throw new Error(
      `\`${profile.defaultBranch}\`, the default branch that ${PROFILE_FILE} names, is not a branch here, so nothing is cleared: the person corrects \`defaultBranch\` there`,
    );
  }
  catchUp(root, profile, log);
  if (clearMerged(root, profile.defaultBranch, log) === 0) {
    log("nothing to clear: no merged work left a branch or a worktree here");
  }
}

/** What a work goes through again once the default branch is in it: its change is read from a new base. */
const judgedAgain = (lane: string): string =>
  lane === "quick" ? "`honsha work check` runs again" : "the work takes another round of review: `honsha review`";

/**
 * Whether a file, from the project's root, is a topic's file of lessons that a merge mends: the project's, and in the
 * hub's repository the hub's. Elsewhere a folder named as the hub's lessons is no store of them.
 */
function isLessonsTopic(path: string, inHub: boolean): boolean {
  return [LESSONS_FOLDER, ...(inHub ? [HUB_LESSONS] : [])].some(
    (folder) => path.startsWith(`${folder}/`) && path.endsWith(".md") && isTopic(path.slice(folder.length + 1, -3)),
  );
}

/** A version of a file that a merge left in conflict, as git holds it: its mode and its blob. */
interface Stage {
  mode: string;
  blob: string;
}

/** The files that a merge left in conflict, by their path from the top of the repository, each with its versions by stage. */
function unmergedFiles(root: string): Map<string, Map<number, Stage>> {
  const files = new Map<string, Map<number, Stage>>();
  // `:/` names the whole repository, whatever folder of it the project's root is.
  for (const entry of mustGitNames(root, "ls-files", "--unmerged", "--full-name", "--", ":/")) {
    const [, mode = "", blob = "", stage = "", path = ""] = /^(\d+) ([0-9a-f]+) ([123])\t(.+)$/s.exec(entry) ?? [];
    const stages = files.get(path) ?? new Map<number, Stage>();
    stages.set(Number(stage), { mode, blob });
    files.set(path, stages);
  }
  return files;
}

/**
 * Mends what it can of the conflicts that a merge left: the topics' files of lessons where both sides only added
 * lessons, each a plain file on both sides, which it writes and stages. Gives a line for each conflict that is left,
 * with its reason where it has one: the session resolves them.
 */
function mendConflicts(root: string, log: Log): string[] {
  // Git names a file from the top of the repository, and the project's root may be a folder inside it.
  const prefix = mustGit(root, "rev-parse", "--show-prefix");
  const hub = hubHere();
  const inHub = hub !== null && isOfHub(root, hub);
  const left: string[] = [];
  for (const [path, stages] of unmergedFiles(root)) {
    const shown = shownName(path);
    const fromRoot = path.startsWith(prefix) ? path.slice(prefix.length) : null;
    // The version that both sides had, the work's and the one brought in: read where each is a plain file, never a
    // link, so that what is written in its place stays in the repository.
    const read = (number: number): string | null => {
      const stage = stages.get(number);
      return stage?.mode.startsWith("100") === true ? git(root, "cat-file", "blob", stage.blob) : null;
    };
    const [base, ours, theirs] = [read(1), read(2), read(3)];
    const mended =
      fromRoot !== null &&
      isLessonsTopic(fromRoot, inHub) &&
      (base !== null || !stages.has(1)) &&
      ours !== null &&
      theirs !== null
        ? mendTopic(base, ours, theirs)
        : null;
    if (fromRoot === null || mended === null) {
      left.push(shown);
      continue;
    }
    writeFileSync(join(root, fromRoot), mended.text);
    if (mended.unresolved !== null) {
      left.push(`${shown}: ${mended.unresolved}`);
      continue;
    }
    mustGit(root, "add", "--", fromRoot);
    log(`mended   ${shown}: the lessons of both sides`);
  }
  return left;
}

/**
 * How a merge that stopped is finished: git keeps the lines of its conflicts, as comments, in a message that is not
 * edited, unless it is told to strip them.
 */
const FINISH_MERGE = "`git add` it, then `git commit --no-edit --cleanup=strip`; or go back with `git merge --abort`";

/**
 * `honsha work update`: brings the default branch into the work's, with a merge and never a rebase, since the branch
 * may be pushed and nothing is forced: origin's, fetched first, where the profile names a host, and the local one
 * where it names none. A conflict of lessons that both sides added to one topic is mended; at any other, the merge
 * stops in progress, and each file is named. It pushes nothing: the close does, on the person's word.
 */
export function workUpdate(folder: string, log: Log): void {
  const { root, profile } = projectAt(folder);
  const work = currentWork(root);
  if (isClosed(work.text)) {
    throw new Error(
      `${work.path} is closed: \`honsha work reopen\` comes first, and its change to the work's file is committed before this`,
    );
  }
  if (git(root, "rev-parse", "--verify", "--quiet", "MERGE_HEAD") !== null) {
    throw new Error(`a merge is in progress: resolve each of its files, ${FINISH_MERGE}; then run this again`);
  }
  const uncommitted = mustGit(root, "status", "--porcelain");
  if (uncommitted !== "") {
    throw new Error(
      `there are changes that are not committed, and a merge over them could lose them: commit them first\n${uncommitted}`,
    );
  }
  const { defaultBranch, provider } = profile;
  const hosted = provider !== "none";
  // What git says of a fetch that failed is not shown: it may hold the address of origin, credentials and all.
  if (hosted && !tryGit(root, "fetch", "--quiet", "origin", defaultBranch).ok) {
    throw new Error("origin did not answer, so nothing was brought in: run this again once it does");
  }
  const from = hosted ? `origin/${defaultBranch}` : defaultBranch;
  const ref = hosted ? `refs/remotes/${from}` : `refs/heads/${from}`;
  if (git(root, "rev-parse", "--verify", "--quiet", ref) === null) {
    throw new Error(`${from} is not a branch here, so nothing was brought in`);
  }
  if (tryGit(root, "merge-base", "--is-ancestor", ref, "HEAD").ok) {
    log(`nothing to bring in: ${work.branch} holds ${from} already`);
    return;
  }
  const count = Number(mustGit(root, "rev-list", "--count", `HEAD..${ref}`));
  const lane = parseWork(work.text).header.get("Lane") ?? "";
  // Git's own message, as it writes it for a branch of origin's and for one of its own: the commit-msg hook lets it
  // through. The ref is given whole, so that no branch of the same name is taken for it.
  const message = `Merge ${hosted ? "remote-tracking " : ""}branch '${from}' into ${work.branch}`;
  const merged = tryGit(root, "merge", "--no-ff", "--no-edit", "--message", message, ref);
  if (!merged.ok) {
    if (git(root, "ls-files", "--unmerged", "--", ":/") === "") {
      const going = git(root, "rev-parse", "--verify", "--quiet", "MERGE_HEAD") !== null;
      throw new Error(
        `git did not make the merge${going ? ", which is in progress: go back with `git merge --abort`" : ""}\n${merged.output}`,
      );
    }
    const left = mendConflicts(root, log);
    if (left.length > 0) {
      for (const line of left) log(`conflict ${line}`);
      throw new Error(
        `the merge of ${from} stops at ${left.length} conflict${left.length === 1 ? "" : "s"}: resolve each file named above so that it holds what both sides mean, ` +
          `${FINISH_MERGE}. Then ${judgedAgain(lane)}`,
      );
    }
    const committed = tryGit(root, "commit", "--no-edit", "--cleanup=strip");
    if (!committed.ok) {
      throw new Error(
        `the lessons are mended, and git did not commit the merge, which is in progress: go back with \`git merge --abort\`\n${committed.output}`,
      );
    }
  }
  log(`merged   ${from} into ${work.branch}: ${count} commit${count === 1 ? "" : "s"} brought in`);
  log("");
  log(`Next: the work's base moved to ${from}, so ${judgedAgain(lane)}; then finish as before.`);
}
