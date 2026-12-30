// What `honsha doctor` says of a project's default branch, of its activities and of its host, in the same words for
// every host: what a host answers, its module asks.

import { hasBranch, git } from "../../base/git.ts";
import { hostOf } from "../../base/host.ts";
import type { Host } from "../../base/module.ts";
import { PROFILE_FILE } from "../../base/paths.ts";
import { readProfile } from "../../base/profile.ts";
import { mergedDefault, mergedProfile, type Project } from "../../base/project.ts";
import { isUnsaid, NOT_SAID_PUBLIC, type Readers } from "../../base/readers.ts";
import { lastSeen } from "./host-seen.ts";
import { BETWEEN, hides, problemLines, pointsOf, settingLine, stateOf, wantedOf } from "./host-settings.ts";
import { activityLines } from "./levels.ts";
import { type Fact, type Line, onPoint } from "../../base/report.ts";

export function readersLine(host: string, readers: Readers, saidPublic: boolean | null): string {
  if (readers === "anyone") {
    return saidPublic
      ? `ok       anyone can read the repository on ${host}, and the profile says so (\`public\`)`
      : `wrong    ${NOT_SAID_PUBLIC}`;
  }
  if (readers === "some") return `ok       not everyone can read the repository on ${host}`;
  return `unknown  whether anyone can read the repository on ${host}: it could not be read (${readers.unknown})`;
}

/** Other programs find it by `about`: `docs/programs.md` names it. */
const ofReaders = (line: string): Fact => ({ line, about: "readers" });

const UNSAID_LINE =
  "unknown  whether anyone can read the repository: the plugin knows no host of it to ask, and the profile here and a merged one do not both say it, so what is found of its security is committed as its count alone. The person says it in the profile, `public` true or false, and has that merged";

/** What the person sees to by hand. */
export function unknownHostLines(branch: string): Line[] {
  return [
    onPoint(
      "history",
      `the protection of \`${branch}\` on the repository's host`,
      `unknown  whether the repository's host protects \`${branch}\`: the plugin does not know it, and nothing but the host stops a push or a merge that the guards here miss. The person sees that the host has a rule for the branch`,
    ),
    onPoint(
      "warnings",
      "the warnings of vulnerable dependencies on the repository's host",
      `unknown  whether the repository's host warns of vulnerable dependencies: the plugin does not know it, and ${BETWEEN}. The person sees that the host, or a job that it runs by the clock, does`,
    ),
  ];
}

const UNASKED = "it was not asked, by `--without-host`";

const unasked = (fact: Fact): Fact => ({ ...fact, asked: false });

/** Where the host is not to be asked. None of what needs its answer passes for being in order. */
export function unaskedLines(host: Host, project: Project): Line[] {
  return [
    ...pointsOf(host, project).map(({ key, name }) =>
      unasked(onPoint(key, name, `unknown  whether ${host.label} has ${name}: ${UNASKED}`)),
    ),
    ...problemLines(lastSeen(project).problem),
    unasked(ofReaders(`unknown  whether anyone can read the repository on ${host.label}: ${UNASKED}`)),
  ];
}

export function hostLines(host: Host, project: Project): Line[] {
  const { root, profile } = project;
  const asked = host.asked(root);
  const { seen, problem } = lastSeen(project);
  return [
    ...wantedOf(host, project, asked).map((wanted) => {
      const state = stateOf(wanted, seen);
      const does = state.is === "no" ? "sets it" : hides(state) ? "notes it for the sessions" : null;
      const how = does === null ? "" : `. \`honsha host\` gives the person the line that ${does}`;
      return onPoint(wanted.key, wanted.name, `${settingLine(host.label, wanted, state)}${how}`);
    }),
    ...problemLines(problem),
    ofReaders(readersLine(host.label, asked.readers(), profile.public)),
  ];
}

export function projectLines(project: Project, asksHost = true): Line[] {
  const { root, profile } = project;
  const { defaultBranch, provider } = profile;
  const lines: Line[] = activityLines(profile).map(({ activity, line }) => `ok       ${activity} on ${line}`);
  const named = readProfile(root).defaultBranch;
  const merged = mergedDefault(root);
  if (named !== defaultBranch) {
    lines.unshift(
      `unknown  the default branch: ${PROFILE_FILE} names \`${named}\` here, and the one that was merged names \`${defaultBranch}\`, which stands until this one is merged. Where the host has another default branch by now, \`git remote set-head origin --auto\` tells the clone`,
    );
  } else if (merged !== null && merged !== named) {
    lines.unshift(
      `unknown  the default branch: the ${PROFILE_FILE} that was merged names \`${merged}\`, which is no branch here, so \`${named}\` counts, as it says here: have that merged`,
    );
  } else if (merged === null && mergedProfile(root, named) !== null) {
    lines.unshift(
      `unknown  the default branch: the one that changes are merged into holds no ${PROFILE_FILE} in this clone, or is not known, so \`${named}\` counts, as it says here, and a branch that names itself is not held to another one`,
    );
  }
  // A branch that is not there is a name written wrong, or the `main` of a profile that names none where the repository
  // calls it otherwise. A repository with no commit has no branch to miss.
  if (git(root, "rev-parse", "--verify", "--quiet", "HEAD") !== null && !hasBranch(root, named)) {
    lines.unshift(
      `wrong    the default branch: \`${named}\` is not a branch of this repository, and it is the one that the guards protect. Correct \`defaultBranch\` in ${PROFILE_FILE}`,
    );
  }
  const host = hostOf(profile);
  if (host !== null) return [...lines, ...(asksHost ? hostLines : unaskedLines)(host, project)];
  if (isUnsaid(project)) lines.push(ofReaders(UNSAID_LINE));
  if (provider !== "none") return [...lines, ...unknownHostLines(defaultBranch)];
  if (git(root, "remote", "get-url", "origin") === null) return lines;
  return [
    ...lines,
    `wrong    the host: the repository has an \`origin\`, and the profile names none. The person says which it is: \`provider\` in ${PROFILE_FILE}`,
  ];
}
