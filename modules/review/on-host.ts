// The checks of the host that a commit passes before the default branch moves to it, by the profile's `publishChecks`.
// A host checks only what it holds, so the commit goes there first on a branch of its own.

import { askingOrigin, git, mustGit, withoutCredentials } from "../../base/git.ts";
import { hostOf } from "../../base/host.ts";
import type { Host } from "../../base/module.ts";
import type { Log, Project } from "../../base/project.ts";
import { asCode } from "../../base/text.ts";
import { checksToPass, settingsOf } from "./settings.ts";

/** The commit that this clone has on such a branch of origin's. */
const PASSING = "refs/honsha/passing";

const branchOf = (commit: string): string => `publish/${commit.slice(0, 12)}`;

const MINUTE = 60 * 1000;
const EVERY = MINUTE / 4;
/** Counted while none of the named checks runs: one that waits for another begins only once that one ended. */
const BEGINS_WITHIN = 5 * MINUTE;
const ENDS_WITHIN = 60 * MINUTE;
/** A host that does not answer once may answer the next time. */
const MOST_UNKNOWN = 5;

export interface Waiting {
  host: Host | null;
  /** Waits, and gives how many milliseconds went by. */
  pause(ms: number): number;
}

function pause(ms: number): number {
  const from = Date.now();
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  return Date.now() - from;
}

/** Asked of origin, since what git says of a branch that it does not find is in the person's language. */
function isGone(root: string, branch: string): boolean {
  const { ok, stdout } = askingOrigin(root, ["ls-remote", "--heads", "origin", `refs/heads/${branch}`]);
  return ok && stdout.trim() === "";
}

/** Takes away the branch that a commit went to the host on: the one of a change that was corrected since, too. */
export function dropPassing(root: string, log: Log): void {
  const commit = git(root, "rev-parse", "--verify", "--quiet", PASSING);
  if (commit === null) return;
  const branch = branchOf(commit);
  const deleted = askingOrigin(root, ["push", "--quiet", "origin", "--delete", branch]);
  if (!deleted.ok && !isGone(root, branch))
    log(`left     ${branch} on origin, which nothing needs any more: ${withoutCredentials(deleted.output)}`);
  mustGit(root, "update-ref", "-d", PASSING);
}

/**
 * In each run, though the commit may be there already: a host knows nothing of a commit that it does not hold, and the
 * branch may have been taken away since.
 */
function sendToPass(root: string, commit: string, log: Log): string {
  if (git(root, "rev-parse", "--verify", "--quiet", PASSING) !== commit) dropPassing(root, log);
  const branch = branchOf(commit);
  // Written first: of a push whose answer was lost, the next run has to know the branch.
  mustGit(root, "update-ref", PASSING, commit);
  const push = askingOrigin(root, ["push", "origin", `${commit}:refs/heads/${branch}`]);
  if (!push.ok)
    throw new Error(
      `the commit could not be sent to \`${branch}\` for the host to check it, and nothing was published. Run this again once the way is clear:\n${withoutCredentials(push.output)}`,
    );
  return branch;
}

const said = (names: string[]): string => names.map(asCode).join(", ");

/** The person's push is of the commit that the other checks passed on: the host's rule takes no other. */
function takenOut(project: Project, none: string[], commit: string): string {
  const { publishChecks } = settingsOf(project);
  const { defaultBranch } = project.profile;
  const gone = none.filter((name) => !publishChecks.includes(name));
  if (gone.length === 0) return "";
  return `. This change takes ${said(gone)} out of \`publishChecks\`, and is held to it until it is published: have the pipeline run it until then. Where the host cannot any more, the person alone brings this change in, once each other check passed there: they take ${said(gone)} out of the host's rule on ${defaultBranch}, where one asks for it, and run \`git push origin ${commit}:refs/heads/${defaultBranch}\`. Then run this again, which ends the publication`;
}

/**
 * Gives what the host proved, one line each, and throws where the default branch is not to move. How a check stands is
 * the commit's, so a run that goes on with the same commit goes on from there.
 */
export function mustPassOnHost(
  project: Project,
  commit: string,
  log: Log,
  { host, pause: wait }: Waiting = { host: hostOf(project.profile), pause },
): string[] {
  const { root, profile } = project;
  const names = checksToPass(project);
  if (names.length === 0) return [];
  if (host === null)
    throw new Error(
      `\`publishChecks\` in the profile asks for checks of the repository's host, and the plugin cannot ask it (\`provider\` is "${profile.provider}"): the person takes the key out, or names a host that the plugin knows`,
    );
  const still = `Nothing was published, and ${profile.defaultBranch} did not move`;
  const short = commit.slice(0, 7);
  const branch = sendToPass(root, commit, log);
  log(
    `sent     ${short} to \`${branch}\`, for ${said(names)} on ${host.label}: ${profile.defaultBranch} moves once they passed`,
  );
  let [waited, idle, unknown] = [0, 0, 0];
  for (;;) {
    const asking = host.asked(root);
    const stands = names.map((name) => ({ name, is: asking.check(commit, name) }));
    const those = (is: string): string[] => stands.filter((each) => each.is === is).map(({ name }) => name);
    const [failed, none] = [those("failed"), those("none")];
    if (failed.length > 0)
      throw new Error(
        `${host.label} says that ${said(failed)} did not pass on ${short}. ${still}. Read there why, on \`${branch}\`: correct the change and have it reviewed again, or, where the cause is not in it, have the person run the check again there, and then run this again`,
      );
    if (those("passed").length === names.length)
      return names.map((name) => `${asCode(name)} on ${host.label}: passed, on ${short}`);
    const unsaid = stands.flatMap(({ is }) => (typeof is === "object" ? [is.unknown] : []));
    unknown = unsaid.length > 0 ? unknown + 1 : 0;
    if (unknown >= MOST_UNKNOWN)
      throw new Error(
        `${host.label} does not say how its checks stand on ${short}. ${still}. Run this again once it does: ${unsaid[0]}`,
      );
    if (none.length > 0 && idle >= BEGINS_WITHIN)
      throw new Error(
        `${host.label} began no check named ${said(none)} on ${short}. ${still}. The project's pipeline has to run on a push to \`publish/**\`, and \`publishChecks\` to name its checks as the host does, with each that another of them waits for: a job that it skips has not begun${takenOut(project, none, commit)}`,
      );
    if (waited >= ENDS_WITHIN)
      throw new Error(
        `${said(names)} did not end on ${host.label} within an hour. ${still}: run this again, which goes on from there`,
      );
    const went = wait(EVERY);
    waited += went;
    idle = those("running").length > 0 ? 0 : idle + went;
  }
}
