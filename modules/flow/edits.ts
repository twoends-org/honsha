// Whether a session may edit a file of the project: only inside a work, and in the standard and planned lanes only once
// its plan is approved. The work's own file is always open, since the plan is written there. It judges the session's
// edit tools alone: what a shell command writes gets past it, so it stops a mistake and is no boundary.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { kindIn } from "../../base/files.ts";
import { git } from "../../base/git.ts";
import { guardedDefault } from "../../base/project.ts";
import { BRANCH_PREFIX, isClosed, nameOfBranch, parseWork, planProblems, WORK_FOLDER } from "./work-file.ts";

export interface EditAttempt {
  /** The file to edit, from the project's root, with forward slashes. */
  path: string;
  /** The current branch, empty where HEAD is on none. */
  branch: string;
  /** Asked for only where the edit is refused: git is started for it. */
  defaultBranch(): string;
  /** Reads a file of the project, or gives null where it is missing. */
  read(path: string): string | null;
}

/** Why the edit is refused, in words for the session, or null where it may go on. */
export function editRefusal({ path, branch, defaultBranch, read }: EditAttempt): string | null {
  const name = nameOfBranch(branch);
  if (name === null) {
    return (
      `No work is open: ${branch || "HEAD"} is not a work's branch (\`${BRANCH_PREFIX}<number>-<slug>\`). ` +
      `Follow the skill \`honsha:work\` from its first step; \`honsha work new\` opens the work, from ${defaultBranch()} or from a branch that holds nothing of its own.`
    );
  }
  const file = `${WORK_FOLDER}/${name}.md`;
  if (path === file) return null;
  const text = read(file);
  if (text === null)
    return `${file} is missing, and it is the file of this branch's work: restore it before you change anything else.`;
  if (isClosed(text)) {
    return `The work ${name} is closed. If the person asks for more on it, \`honsha work reopen\` opens it again; anything else is a new work.`;
  }
  const problems = planProblems(parseWork(text));
  if (problems.length > 0) {
    return (
      `The plan of ${name} is not approved yet, so only ${file} may be edited: ${problems.join("; ")}. ` +
      "Write the plan there, show it to the person, and stop until they say yes."
    );
  }
  return null;
}

/** Why the edit of a file of the project is refused as things stand there, or null where it may go on. */
export function editRefused(root: string, path: string): string | null {
  const refused = editRefusal({
    path,
    branch: git(root, "branch", "--show-current") ?? "",
    defaultBranch: () => guardedDefault(root),
    // Through no symbolic link, which a repository may hold and which may lead out of it.
    read: (file) => (kindIn(root, file) === "file" ? readFileSync(join(root, file), "utf8") : null),
  });
  // A repository that has no commit yet has nothing to open a work from. Git is asked for it only where it decides.
  return refused !== null && git(root, "rev-parse", "--verify", "--quiet", "HEAD") === null ? null : refused;
}
