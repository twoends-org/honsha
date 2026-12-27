// The work as the other modules see it: the change that is open, what was asked of it, and the work that a command of
// the plugin opens for a change of its own.

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { baseOf } from "./base.ts";
import { git, mustGit } from "../../base/git.ts";
import type { Asked, OpenChange, OwnChange } from "../../base/module.ts";
import type { Log, Project } from "../../base/project.ts";
import { currentWork, type CurrentWork, sinceApproval } from "./current.ts";
import { workNew } from "./open.ts";
import {
  slugOf,
  ASKED_SECTIONS,
  askedProblems,
  isClosed,
  isLane,
  LANES,
  nameOfBranch,
  parseWork,
  replaceSection,
} from "./work-file.ts";

/** The name of the work of the branch that is taken out, or null where it is no work's. */
const nameHere = (root: string): string | null => nameOfBranch(git(root, "branch", "--show-current") ?? "");

export const openOf = ({ name, path, text }: CurrentWork): OpenChange => ({
  name,
  account: [path],
  ended: isClosed(text),
});

export const openWork = ({ root }: Project): OpenChange | null =>
  nameHere(root) === null ? null : openOf(currentWork(root));

export function askedOf({ root, profile }: Project, log: Log): Asked {
  const work = currentWork(root);
  const parsed = parseWork(work.text);
  const lane = parsed.header.get("Lane") ?? "";
  // The line is read as it is written: a lane with words after it would otherwise pass for none of the three.
  if (!isLane(lane))
    throw new Error(`${work.path}: "Lane" must be ${LANES.join(", ")}, alone on its line: it is "${lane}"`);
  const lacking = lane === "quick" ? [] : askedProblems(work.text);
  if (lacking.length > 0) {
    throw new Error(
      `the change is read against what the person asked and approved, and ${work.path} lacks it:\n${lacking.join("\n")}`,
    );
  }
  const base = baseOf(root, profile.defaultBranch);
  if (base.line !== null) log(base.line);
  if (base.commit === null)
    throw new Error(`${profile.defaultBranch} is not a branch here, so the change has no base to be read from`);
  return {
    change: { name: work.name, base: base.commit, baseBranch: base.branch, account: [work.path] },
    sections: ASKED_SECTIONS.map((heading) => [heading, (parsed.sections.get(heading) ?? []).join("\n").trim()]),
    criteria: parsed.sections.get("Acceptance criteria") ?? [],
    since: sinceApproval(root, base.commit, work),
    readByAll: lane === "planned" ? "the planned lane, whose changes every reviewer reads" : null,
    unreviewed:
      lane === "quick"
        ? {
            why: "the quick lane has no review",
            otherwise: "raise the lane with `honsha work lane planned`, and go on from its plan",
          }
        : null,
  };
}

/** Writes a work's outcome and commits it with the files that the command made. */
function ownOf(root: string, work: CurrentWork): OwnChange {
  return {
    ...openOf(work),
    commit(files, message, { changed, left }) {
      const outcome = replaceSection(
        work.text,
        "### What changed",
        changed.map((line) => `- ${line}`),
      );
      writeFileSync(join(root, work.path), replaceSection(outcome, "### Left over", left));
      const all = [...files, work.path];
      if (mustGit(root, "status", "--porcelain", "--", ...all) !== "") {
        mustGit(root, "add", "--", ...all);
        // These files alone, whatever else is staged: a work of the quick lane has no review that would read it.
        mustGit(root, "commit", "--message", message, "--", ...all);
      }
    },
    next: "run `honsha work check`, and do what its last lines say",
  };
}

export function isOwn({ root }: Project, slug: string): boolean {
  const name = nameHere(root);
  return name !== null && slugOf(name) === slug;
}

export function ownOpen({ root, profile }: Project, slug: string): OwnChange | null {
  const name = nameHere(root);
  if (name === null) return null;
  if (slugOf(name) !== slug) {
    throw new Error(
      `the work ${name} is open here, and what this command makes is a work of its own: it starts from ${profile.defaultBranch}`,
    );
  }
  return ownOf(root, currentWork(root));
}

export function ownWork(
  { root }: Project,
  { slug, title, intent }: { slug: string; title: string; intent: string[] },
  now: Date,
  log: Log,
): OwnChange {
  // What opening the work says is the session's to read: that the default branch may be behind its host, the lessons.
  // Its next step, to write the Intent, is not this work's, whose Intent is written here. A blank line goes on only
  // before a line that is passed on.
  let blank = false;
  workNew(root, { slug, lane: "quick", title, now }, (line) => {
    if (line.startsWith("Next:")) return;
    if (line === "") {
      blank = true;
      return;
    }
    if (blank) log("");
    blank = false;
    log(line);
  });
  const work = currentWork(root);
  const text = replaceSection(work.text, "## Intent", intent);
  writeFileSync(join(root, work.path), text);
  return ownOf(root, { ...work, text });
}
