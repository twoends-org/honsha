// `honsha work new` and `honsha work lane`: how a work begins, and how it takes a larger lane. A work is one file under
// `docs/work/` and one branch, `work/<the file's name>`, so that each is found from the other.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cardsOf } from "../../base/cards.ts";
import { kindIn, refuseLink } from "../../base/files.ts";
import { git, hasBranch, mustGit, tryGit } from "../../base/git.ts";
import { PROFILE_FILE } from "../../base/paths.ts";
import { type Log, type Project, projectAt } from "../../base/project.ts";
import { modulesOn } from "../../base/registry.ts";
import { currentWork } from "./current.ts";
import { catchUp, clearMerged, named } from "./merged.ts";
import {
  BRANCH_PREFIX,
  checkSlug,
  highestNumber,
  isClosed,
  isLane,
  LANES,
  momentOf,
  nameOfBranch,
  NOT_IN_QUICK,
  parseWork,
  raiseLane,
  removeSection,
  renderWork,
  titleOfSlug,
  WORK_FOLDER,
  workName,
} from "./work-file.ts";

const TEMPLATE = join(import.meta.dirname, "work.md");

/** The names that works already have, as files here and on the default branch, and as branches here or on a remote. */
function takenNames(root: string, defaultBranch: string): string[] {
  const folder = join(root, WORK_FOLDER);
  const files = kindIn(root, WORK_FOLDER) === "folder" ? readdirSync(folder).map(named) : [];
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

interface NewWork {
  slug: string;
  lane: string;
  title?: string;
  /** What the work answers, in the person's words: an entry of a list of theirs, an issue, a ticket. */
  reference?: string;
  /** When the work is opened: its file gives the moment, on this machine's clock. */
  now: Date;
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

/** What a plan of the planned lane is written after: the cards of the practice, where a module that is on has one. */
const beforePlanned = ({ profile }: Project): string[] =>
  cardsOf(modulesOn(profile), "card").length === 0
    ? []
    : ["Before the plan, run `honsha topics`: the plan names what of it bears on this work."];

/** What a session does where a work cannot start, in a folder that may be a worktree. */
function startFrom(defaultBranch: string): string {
  return `switch to ${defaultBranch} first, or, where another folder has it, to its commit: \`git switch --detach ${defaultBranch}\``;
}

export function workNew(folder: string, { slug, lane, title, reference, now }: NewWork, log: Log): void {
  const project = projectAt(folder);
  const { root, profile } = project;
  checkSlug(slug);
  if (!isLane(lane)) throw new Error(`the lane must be ${LANES.join(", ")}: it is "${lane}"`);
  // It is one line of the file's header, and a `<…>` there would be a place that waits to be filled.
  if (reference !== undefined && (reference.trim() === "" || reference.length > 100 || /[\p{Cc}<>]/u.test(reference))) {
    throw new Error("--reference takes one line of 100 characters at most, with no `<` and no `>`, such as `issue 12`");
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
  // The work's trace of what it answers: the plugin reads nothing there.
  if (reference !== undefined) {
    text = text.replace(/^- Branch: .*$/m, (entry) => `${entry}\n- Reference: ${reference.trim()}`);
  }

  // Asked of the folder as it stands, before the branch is made, and once more where the branch brought other files.
  const noLink = (then?: string): void => refuseLink(root, path, "a work's file", then);
  noLink();
  mustGit(root, "switch", "--create", branch, ...(elsewhere ? [local] : []));
  if (elsewhere) noLink(`. The branch ${branch} is made and holds no file of its work: stop and tell the person`);
  mkdirSync(join(root, WORK_FOLDER), { recursive: true });
  writeFileSync(join(root, path), text);
  log(`created  ${path}`);
  log(`switched to ${branch}`);
  if (elsewhere && current !== "") dropStart(root, current, log);
  clearMerged(root, defaultBranch, log);
  const before = modulesOn(profile).flatMap((module) => module.opening?.(project) ?? []);
  if (before.length > 0) log("");
  for (const line of before) log(line);
  log("");
  log(
    lane === "quick"
      ? "Next: write the person's request under Intent, then do the work."
      : "Next: fill Intent, Scope, Acceptance criteria and Plan in, run `honsha work plan`, then stop for the person's yes.",
  );
  if (lane === "planned") for (const line of beforePlanned(project)) log(line);
}

/**
 * `honsha work lane <lane>`: the current work takes a larger lane, as it does when a case of that lane appears in it.
 * A work that was quick gains the sections that its file lacks, and its plan then waits for the person's approval as
 * any other does: the edit gate reads the same file.
 */
export function workLane(folder: string, lane: string, log: Log): void {
  const project = projectAt(folder);
  const { root } = project;
  const work = currentWork(root);
  if (!isLane(lane)) throw new Error(`the lane must be ${LANES.join(", ")}: it is "${lane}"`);
  if (isClosed(work.text)) throw new Error(`${work.path} is closed: \`honsha work reopen\` comes first`);
  const was = parseWork(work.text).header.get("Lane") ?? "";
  writeFileSync(join(root, work.path), raiseLane(work.text, lane, readFileSync(TEMPLATE, "utf8")));
  log(`raised   ${work.path}: ${was} to ${lane}`);
  log("");
  log("Next: say why under Deviations, in the place of the line that waits for it there: the close refuses the work");
  log("until it is written.");
  if (was === "quick") {
    log(
      "Fill Scope, Acceptance criteria and Plan in, run `honsha work plan`, then stop for the person's yes to the plan:",
    );
    log("until then only the work's file may be edited.");
  } else {
    log("Bring the plan to what the planned lane asks; a plan that changes is approved again.");
  }
  if (lane === "planned") for (const line of beforePlanned(project)) log(line);
}
