// Whether a session may edit a file of the project: only inside a work, and only once its plan is approved where its
// lane has one, but for the work's own file, where the plan is written. It judges the session's edit tools alone, and
// what a shell command writes gets past it: it stops a mistake, and is no boundary.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { kindIn } from "../../base/files.ts";
import { git } from "../../base/git.ts";
import { guardedDefault } from "../../base/project.ts";
import { shownBranch } from "../../base/text.ts";
import { BRANCH_PREFIX, isClosed, nameOfBranch, parseWork, planProblems, WORK_FOLDER } from "./work-file.ts";

export interface EditAttempt {
  /** The file to edit, from the project's root, with forward slashes. */
  path: string;
  /** The current branch, empty where HEAD is on none. */
  branch: string;
  /** Asked for only where the edit is refused: git is started for it. */
  defaultBranch(): string;
  read(path: string): string | null;
}

export function editRefusal({ path, branch, defaultBranch, read }: EditAttempt): string | null {
  const name = nameOfBranch(branch);
  if (name === null) {
    return (
      `No work is open: ${branch === "" ? "HEAD" : shownBranch(branch)} is not a work's branch (\`${BRANCH_PREFIX}<number>-<slug>\`). ` +
      `Follow the skill \`honsha:work\` from its first step; \`honsha work new\` opens the work, from ${defaultBranch()} or from a branch that holds nothing of its own.`
    );
  }
  const file = `${WORK_FOLDER}/${name}.md`;
  if (path === file) return null;
  const text = read(file);
  if (text === null)
    return `${file} is missing, and it is the file of this branch's work: restore it before you change anything else.`;
  if (isClosed(text)) {
    return `The work ${name} is closed. If the person asks for more on it, or a check of its pull request failed, \`honsha work reopen\` opens it again; anything else is a new work.`;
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
