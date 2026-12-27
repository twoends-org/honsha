// What `honsha doctor` says of the project beside what the other modules say: its default branch, its activities, and
// its host, in words that are the same for every host. What a host answers, its module asks.

import { hasBranch, git } from "../../base/git.ts";
import { hostOf } from "../../base/host.ts";
import type { Host } from "../../base/module.ts";
import { PROFILE_FILE } from "../../base/paths.ts";
import { readProfile } from "../../base/profile.ts";
import { mergedDefault, mergedProfile, type Project } from "../../base/project.ts";
import { NOT_SAID_PUBLIC, type Readers } from "../../base/readers.ts";
import { lastSeen } from "./host-seen.ts";
import { BETWEEN, hides, problemLines, settingLine, stateOf, wantedOf } from "./host-settings.ts";
import { activityLines } from "./levels.ts";
import { type Line, onPoint } from "../../base/report.ts";

/** Whether the profile says of the repository's readers what the host says. */
export function readersLine(host: string, readers: Readers, saidPublic: boolean | null): string {
  if (readers === "anyone") {
    return saidPublic
      ? `ok       anyone can read the repository on ${host}, and the profile says so (\`public\`)`
      : `wrong    ${NOT_SAID_PUBLIC}`;
  }
  if (readers === "some") return `ok       not everyone can read the repository on ${host}`;
  return `unknown  whether anyone can read the repository on ${host}: it could not be read (${readers.unknown})`;
}

/** Of a host that the plugin has no module for: the lines say what the person sees to by hand. */
export function elsewhereLines(branch: string, saidPublic: boolean | null): Line[] {
  return [
    ...(saidPublic === null
      ? [
          "unknown  whether anyone can read the repository: the plugin does not know its host, and the profile does not say it, so what is found of its security is committed as its count alone. The person says it in the profile: `public`, true or false",
        ]
      : []),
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

/** The lines of a host that the plugin knows: each setting, with the way out where one differs or is hidden, and the readers. */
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
    // A repository that anyone can read commits no finding of its security, and only its profile says that it is one.
    readersLine(host.label, asked.readers(), profile.public),
  ];
}

/**
 * The lines of `honsha doctor` that are of no other module: the default branch, the activities, and the host, which is
 * the one place that a session cannot get around, and the one that watches while no session runs.
 */
export function projectLines(project: Project): Line[] {
  const { root, profile } = project;
  const { defaultBranch, provider } = profile;
  const lines = activityLines(profile).map(({ activity, line }) => `ok       ${activity} on ${line}`);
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
  // The guards protect the branch that the profile names: one that is not there, in a repository that has a commit,
  // is a name written wrong, or `main` where the profile names none and the repository calls it otherwise.
  if (git(root, "rev-parse", "--verify", "--quiet", "HEAD") !== null && !hasBranch(root, named)) {
    lines.unshift(
      `wrong    the default branch: \`${named}\` is not a branch of this repository, and it is the one that the guards protect. Correct \`defaultBranch\` in ${PROFILE_FILE}`,
    );
  }
  const host = hostOf(profile);
  if (host !== null) return [...lines, ...hostLines(host, project)];
  if (provider !== "none") return [...lines, ...elsewhereLines(defaultBranch, profile.public)];
  if (git(root, "remote", "get-url", "origin") === null) return lines;
  return [
    ...lines,
    `wrong    the host: the repository has an \`origin\`, and the profile names none. The person says which it is: \`provider\` in ${PROFILE_FILE}`,
  ];
}
