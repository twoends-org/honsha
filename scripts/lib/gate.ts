// Whether a session may edit a file of a project that has joined: only inside a piece of work, and in the standard
// and planned lanes only once its plan is approved. The work's own file is always open, since the plan is written
// there. It judges the session's edit tools alone: what a shell command writes gets past it, so it stops a mistake
// and is no boundary.

import { BRANCH_PREFIX, isClosed, nameOfBranch, parseWork, planProblems, WORK_FOLDER } from "./work.ts";

export interface EditAttempt {
  /** The file to edit, from the project's root, with forward slashes. */
  path: string;
  /** False in a repository that has no commit yet, where there is nothing to open a work from. */
  hasCommit: boolean;
  /** The current branch, empty where HEAD is on none. */
  branch: string;
  defaultBranch: string;
  /** Reads a file of the project, or gives null where it is missing. */
  read(path: string): string | null;
}

/** Why the edit is refused, in words for the session, or null where it may go on. */
export function editRefusal({ path, hasCommit, branch, defaultBranch, read }: EditAttempt): string | null {
  if (!hasCommit) return null;
  const name = nameOfBranch(branch);
  if (name === null) {
    return (
      `No work is open: ${branch || "HEAD"} is not a work's branch (\`${BRANCH_PREFIX}<number>-<slug>\`). ` +
      `Follow the skill \`honsha:work\` from its first step; \`honsha work new\`, from ${defaultBranch}, opens the work.`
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
