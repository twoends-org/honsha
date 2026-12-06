// `honsha work new`, `check` and `close`: the steps of a piece of work that need no judgement. A work is one file
// under `docs/work/` and one branch, `work/<the file's name>`, so that each is found from the other.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { git, mustGit, tryGit } from "../lib/git.ts";
import { findProjectRoot, PLUGIN_ROOT, PROFILE_FILE } from "../lib/paths.ts";
import { readProfile, type Profile } from "../lib/profile.ts";
import { runVerify } from "../lib/verify.ts";
import {
  BRANCH_PREFIX,
  checkSlug,
  closeWork,
  highestNumber,
  isClosed,
  isLane,
  LANES,
  nameOfBranch,
  parseWork,
  renderWork,
  reopenWork,
  replaceSection,
  titleOfSlug,
  WORK_FOLDER,
  workName,
  workProblems,
} from "../lib/work.ts";

type Log = (line: string) => void;

interface Project {
  root: string;
  profile: Profile;
}

function projectAt(folder: string): Project {
  const root = findProjectRoot(folder);
  if (root === null) throw new Error(`no ${PROFILE_FILE} at or above ${folder}: run \`honsha init\` first`);
  return { root, profile: readProfile(root) };
}

/** The names that works already have, as files here and as branches here or on a remote. */
function takenNames(root: string): string[] {
  const folder = join(root, WORK_FOLDER);
  const files = existsSync(folder) ? readdirSync(folder).map((file) => file.replace(/\.md$/, "")) : [];
  const ofWork = new RegExp(`^refs/(?:heads|remotes/[^/]+)/${BRANCH_PREFIX}(.+)$`);
  const branches = (git(root, "for-each-ref", "--format=%(refname)", "refs/heads", "refs/remotes") ?? "")
    .split("\n")
    .map((ref) => ofWork.exec(ref)?.[1] ?? "");
  return [...files, ...branches];
}

export interface NewWork {
  slug: string;
  lane: string;
  title?: string;
  /** The day, as `2026-12-06`. */
  today: string;
}

export function workNew(folder: string, { slug, lane, title, today }: NewWork, log: Log): void {
  const { root, profile } = projectAt(folder);
  checkSlug(slug);
  if (!isLane(lane)) throw new Error(`the lane must be ${LANES.join(", ")}: it is "${lane}"`);
  if (git(root, "rev-parse", "--verify", "--quiet", "HEAD") === null) {
    throw new Error(`the repository has no commit yet: make the first one on ${profile.defaultBranch}`);
  }
  const current = git(root, "branch", "--show-current");
  if (current !== profile.defaultBranch) {
    throw new Error(`a work starts from ${profile.defaultBranch}, and this is ${current || "no branch"}: switch to it first`);
  }

  const name = workName(highestNumber(takenNames(root)) + 1, slug);
  const branch = `${BRANCH_PREFIX}${name}`;
  const path = `${WORK_FOLDER}/${name}.md`;
  let text = renderWork(readFileSync(join(PLUGIN_ROOT, "templates", "work.md"), "utf8"), {
    number: name.slice(0, 4),
    title: title?.trim() || titleOfSlug(slug),
    lane,
    branch,
    date: today,
  });
  if (lane === "quick") text = replaceSection(text, "## Plan", ["None: the quick lane has no plan."]);

  mustGit(root, "switch", "--create", branch);
  mkdirSync(join(root, WORK_FOLDER), { recursive: true });
  writeFileSync(join(root, path), text);
  log(`created  ${path}`);
  log(`switched to ${branch}`);
  log("");
  log(
    lane === "quick"
      ? "Next: fill Intent, Scope and Acceptance criteria in, then do the work."
      : "Next: fill Intent, Scope, Acceptance criteria and Plan in, then stop for the person's approval of the plan.",
  );
}

interface CurrentWork {
  name: string;
  branch: string;
  path: string;
  text: string;
}

function currentWork(root: string): CurrentWork {
  const branch = git(root, "branch", "--show-current") ?? "";
  const name = nameOfBranch(branch);
  if (name === null) throw new Error(`${branch || "this"} is no work's branch: a work is opened with \`honsha work new\``);
  const path = `${WORK_FOLDER}/${name}.md`;
  if (!existsSync(join(root, path))) throw new Error(`${path} is missing, and it is the file of this branch's work`);
  return { name, branch, path, text: readFileSync(join(root, path), "utf8") };
}

/** Says whether the work can be closed: its file complete, nothing uncommitted, the project's checks passing. */
function examine({ root, profile }: Project, work: CurrentWork, log: Log) {
  const problems = workProblems(work.text).map((problem) => `${work.path}: ${problem}`);
  const uncommitted = mustGit(root, "status", "--porcelain");
  if (uncommitted !== "") problems.push(`there are changes that are not committed:\n${uncommitted}`);
  if (problems.length > 0) {
    for (const problem of problems) log(`missing  ${problem}`);
    throw new Error(`the work cannot be closed yet: ${problems.length} thing${problems.length === 1 ? "" : "s"} missing`);
  }
  const run = runVerify(root, profile.verify, log);
  if (!run.passed) throw new Error("the work cannot be closed yet: the project's checks fail");
  return run;
}

export function workCheck(folder: string, log: Log): void {
  const project = projectAt(folder);
  const work = currentWork(project.root);
  if (isClosed(work.text)) {
    log(`${work.path} is closed already.`);
    return;
  }
  examine(project, work, log);
  log("");
  log("The work can be closed. Show the person what changed and how to try it, and stop for their word:");
  log("`honsha work close` is run on their yes.");
}

function nextSteps({ profile }: Project, work: CurrentWork): string[] {
  const merge = `The person merges ${work.branch} into ${profile.defaultBranch}: you never do.`;
  if (profile.provider === "none") return [merge];
  if (profile.provider === "other") return ["Open the merge request on the repository's host, with the work's file as its text.", merge];
  const title = parseWork(work.text).title.replaceAll('"', '\\"');
  return [
    "Open the pull request:",
    `  gh pr create --base ${profile.defaultBranch} --head ${work.branch} --title "${title}" --body-file ${work.path}`,
    merge,
  ];
}

export function workClose(folder: string, today: string, log: Log): void {
  const project = projectAt(folder);
  const { root, profile } = project;
  const work = currentWork(root);

  if (!isClosed(work.text)) {
    const run = examine(project, work, log);
    const commit = mustGit(root, "rev-parse", "--short", "HEAD");
    const verification = [
      ...run.results.map((result) => `- \`${result.command}\`: passed`),
      "",
      `Verified on commit ${commit}, ${today}, by \`honsha work close\`.`,
    ];
    writeFileSync(join(root, work.path), closeWork(work.text, verification, today));
  }
  // A close that was cut short after it wrote the file finds the file closed and not committed: it goes on from there.
  if (mustGit(root, "status", "--porcelain", "--", work.path) !== "") {
    mustGit(root, "add", "--", work.path);
    mustGit(root, "commit", "--message", `docs(work): close ${work.name}`);
    log(`closed   ${work.path}`);
  } else {
    log(`${work.path} is closed already.`);
  }

  if (profile.provider !== "none") {
    const push = tryGit(root, "push", "--set-upstream", "origin", work.branch);
    if (!push.ok) {
      throw new Error(`the work is closed, and its push failed. Run \`honsha work close\` again once this is solved:\n${push.output}`);
    }
    log(`pushed   ${work.branch}`);
  }
  log("");
  for (const line of nextSteps(project, work)) log(line);
}

/** Opens a closed work again, for what the person asks of it before they merge. The next close verifies it anew. */
export function workReopen(folder: string, log: Log): void {
  const { root } = projectAt(folder);
  const work = currentWork(root);
  if (!isClosed(work.text)) throw new Error(`${work.path} is open already`);
  writeFileSync(join(root, work.path), reopenWork(work.text));
  log(`reopened ${work.path}`);
  log("");
  log("Next: do what the person asked, inside the work's scope, and finish as before: check, their word, close.");
}
