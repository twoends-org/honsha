// What `honsha doctor` says of the project beside what the other modules say: its default branch, its activities, and
// its host, in words that are the same for every host. What a host answers, its module asks.

import { hasBranch, git } from "../../base/git.ts";
import { hostOf } from "../../base/host.ts";
import type { Host, Said } from "../../base/module.ts";
import { PROFILE_FILE } from "../../base/paths.ts";
import type { Project } from "../../base/project.ts";
import { NOT_SAID_PUBLIC, type Readers } from "../../base/readers.ts";
import { activityLines } from "./levels.ts";

export function protectionLine(host: string, branch: string, protects: Said<"yes" | "no">): string {
  if (protects === "yes") return `ok       ${host} protects \`${branch}\``;
  if (protects === "no") {
    return (
      `missing  the protection of \`${branch}\` on ${host}: nothing there stops a push or a merge that the guards here ` +
      "miss. The person sets a rule for the branch in the repository's settings"
    );
  }
  return `unknown  whether ${host} protects \`${branch}\`: it could not be read (${protects.unknown})`;
}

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

/** A vulnerability that is found in what the project holds already comes with time, and no work brings it in. */
const BETWEEN =
  "between two reviews of the upkeep nothing else tells of a vulnerability that is found in a dependency the project holds already";

/** Whether the host warns of a vulnerability that is found in a dependency after the project took it. */
export function warningsLine({ label, warnings }: Pick<Host, "label" | "warnings">, warns: Said<"on" | "off">): string {
  if (warns === "on") return `ok       ${label} warns of vulnerable dependencies (${warnings})`;
  if (warns === "off") {
    return `missing  ${label}'s warnings of vulnerable dependencies: they are off for this repository, and ${BETWEEN}. The person turns ${warnings} on in the repository's settings`;
  }
  return `unknown  whether ${label} warns of vulnerable dependencies (${warnings}): it could not be read (${warns.unknown})`;
}

/** Of a host that the plugin has no module for: the lines say what the person sees to by hand. */
export function elsewhereLines(branch: string, saidPublic: boolean | null): string[] {
  return [
    ...(saidPublic === null
      ? [
          "unknown  whether anyone can read the repository: the plugin does not know its host, and the profile does not say it, so what is found of its security is committed as its count alone. The person says it in the profile: `public`, true or false",
        ]
      : []),
    `unknown  whether the repository's host protects \`${branch}\`: the plugin does not know it, and nothing but the host stops a push or a merge that the guards here miss. The person sees that the host has a rule for the branch`,
    `unknown  whether the repository's host warns of vulnerable dependencies: the plugin does not know it, and ${BETWEEN}. The person sees that the host, or a job that it runs by the clock, does`,
  ];
}

function hostLines(host: Host, { root, profile }: Project): string[] {
  const asked = host.asked(root);
  return [
    protectionLine(host.label, profile.defaultBranch, asked.protects(profile.defaultBranch)),
    warningsLine(host, asked.warns()),
    // A repository that anyone can read commits no finding of its security, and only its profile says that it is one.
    readersLine(host.label, asked.readers(), profile.public),
  ];
}

/**
 * The lines of `honsha doctor` that are of no other module: the default branch, the activities, and the host, which is
 * the one place that a session cannot get around, and the one that watches while no session runs.
 */
export function projectLines(project: Project): string[] {
  const { root, profile } = project;
  const { defaultBranch, provider } = profile;
  const lines = activityLines(profile).map(({ activity, line }) => `ok       ${activity} on ${line}`);
  // The guards protect the branch that the profile names: one that is not there, in a repository that has a commit,
  // is a name written wrong, or `main` where the profile names none and the repository calls it otherwise.
  if (git(root, "rev-parse", "--verify", "--quiet", "HEAD") !== null && !hasBranch(root, defaultBranch)) {
    lines.unshift(
      `wrong    the default branch: \`${defaultBranch}\` is not a branch of this repository, and it is the one that the guards protect. Correct \`defaultBranch\` in ${PROFILE_FILE}`,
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
