// `honsha work plan`: what the plan of the open work lacks before the person reads it, and which other open works say
// that they write the same paths. It judges no plan, changes nothing and refuses nothing: the person decides whether
// two works that meet go on together or one after the other.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { kindIn } from "../../base/files.ts";
import { git } from "../../base/git.ts";
import { type Log, projectAt } from "../../base/project.ts";
import { worktrees } from "../../base/worktrees.ts";
import { currentWork } from "./current.ts";
import { WORK_REFS } from "./merged.ts";
import {
  askedProblems,
  isClosed,
  isMissingApproval,
  meeting,
  nameOfBranch,
  parseWork,
  WORK_FOLDER,
  writesOf,
} from "./work-file.ts";

/** The files of the works that are not merged, by name: as a folder of this machine has each, or as its branch does. */
function openWorks(root: string, defaultBranch: string): Map<string, string> {
  const local = `refs/heads/${defaultBranch}`;
  // Every branch of a work, those that git calls merged too: one whose plan is not committed yet holds no commit.
  const refs = git(root, "for-each-ref", "--format=%(refname)", ...WORK_REFS) ?? "";
  const trees = worktrees(root) ?? [];
  const found = new Map<string, string>();
  // The branches of this machine come first, as git sorts them, and one of origin's with the same name adds nothing.
  for (const ref of refs.split("\n").filter((each) => each !== "")) {
    const name = nameOfBranch(ref.replace(/^refs\/(?:heads|remotes\/origin)\//, ""));
    if (name === null || found.has(name)) continue;
    const path = `${WORK_FOLDER}/${name}.md`;
    // The default branch holds the file of a work that was merged in commits of its own.
    if (git(root, "cat-file", "-e", `${local}:${path}`) !== null) continue;
    // A plan that waits for its approval may not be committed yet: the folder that has the branch out holds it.
    const folder = trees.find(({ branch }) => branch === ref)?.folder;
    const isThere = folder !== undefined && kindIn(folder, path) === "file";
    const text = isThere ? readFileSync(join(folder, path), "utf8") : git(root, "show", `${ref}:${path}`);
    if (text !== null) found.set(name, text);
  }
  return found;
}

export function workPlan(folder: string, log: Log): void {
  const { root, profile } = projectAt(folder);
  const work = currentWork(root);
  if (isClosed(work.text)) throw new Error(`${work.path} is closed: \`honsha work reopen\` comes first`);
  if (parseWork(work.text).header.get("Lane") === "quick") return log("The quick lane has no plan.");
  const lacks = askedProblems(work.text).filter((problem) => !isMissingApproval(problem));
  const ours = writesOf(work.text);
  if (ours.length === 0) lacks.push('"Plan" does not name the paths that the work writes, after "Writes:"');
  for (const problem of lacks) log(`missing  ${work.path}: ${problem}`);
  if (lacks.length > 0) throw new Error("the plan is not ready for the person: fill in what is missing");

  let met = 0;
  let unsaid = 0;
  for (const [name, text] of openWorks(root, profile.defaultBranch)) {
    if (name === work.name) continue;
    const theirs = writesOf(text);
    if (theirs.length === 0) {
      unsaid += 1;
      log(`unknown  ${name}, a work that is not merged yet, does not say which paths it writes`);
      continue;
    }
    const both = meeting(ours, theirs);
    if (both.length === 0) continue;
    met += 1;
    log(`warning  ${name}, a work that is not merged yet, writes in the same paths as this one: ${both.join(", ")}`);
  }
  if (met + unsaid === 0) log("ok       no other open work writes the paths that this one names");
  log("");
  if (met > 0) {
    log(
      "Tell the person with the plan, and propose which of the works comes first: the other then starts from a default",
    );
    log("branch that holds it, or brings it in with `honsha work update`.");
  }
  log("Show the plan to the person, and stop for their yes.");
}
