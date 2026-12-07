// `honsha doctor`: says what the plugin finds on this machine and in this project, and for what is missing, what it
// costs and how to install it. It installs nothing: a tool comes onto the machine by the person's hand.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { git } from "../lib/git.ts";
import {
  alertsLine,
  alertsOf,
  elsewhereLines,
  isPipeline,
  pipelineLine,
  protectionLine,
  protectionOf,
} from "../lib/host.ts";
import { JUDGING, MODELS_FILE, parseModels } from "../lib/models.ts";
import { findProjectRoot, PROFILE_FILE } from "../lib/paths.ts";
import { ensureHook, HOOKS, type HookName, type HookState } from "../lib/git-hooks.ts";
import { readProfile, type Profile } from "../lib/profile.ts";
import { machineFolder, type Log } from "../lib/project.ts";
import { GH, GIT, GITLEAKS, installHint, isTooOld, OSV, toolVersion, type Tool } from "../lib/scan.ts";

/** Says one tool in a line, and gives whether it is there. */
function tool(each: Tool, log: Log): boolean {
  const version = toolVersion(each);
  if (version === null) log(`missing  ${each.name}: without it ${each.without}. Install: ${installHint(each)}`);
  else if (each.oldest !== undefined && isTooOld(version, each.oldest))
    log(
      `old      ${each.name} ${version}: the plugin needs ${each.oldest.join(".")} or later. Update: ${installHint(each)}`,
    );
  else log(`ok       ${each.name} ${version}`);
  return version !== null;
}

function hookLine(name: HookName, title: string, state: HookState): string {
  const lines: Record<HookState, string> = {
    placed: `ok       ${title}, which was missing and is now in place`,
    updated: `ok       ${title}, which was old and is now the plugin's`,
    current: `ok       ${title}`,
    foreign: `missing  ${title}: the repository has a ${name} hook of its own, which the plugin does not touch`,
    "hooks-path": `missing  ${title}: the repository keeps its hooks elsewhere (\`core.hooksPath\`)`,
    "not-a-repository": "missing  a git repository: the folder holds a profile and no repository",
  };
  return lines[state];
}

/** Which model the plugin's reviewers and assessors run on here, and the file where the person says so. */
function modelsLine(machine: string): string {
  const file = join(machine, MODELS_FILE).replaceAll("\\", "/");
  const session = "ok       the reviewers and assessors run on the session's model";
  if (!existsSync(file)) return `${session}: write \`{"${JUDGING}": "<a model>"}\` in ${file} to give them another`;
  try {
    const model = parseModels(readFileSync(file, "utf8"))[JUDGING];
    return model === undefined
      ? `${session}: ${file} names no model for \`${JUDGING}\``
      : `ok       the reviewers and assessors run on \`${model}\`, which ${file} names for \`${JUDGING}\``;
  } catch (error) {
    return `wrong    ${error instanceof Error ? error.message : String(error)} (${file})`;
  }
}

/**
 * Whether the lines that a work adds are held to a coverage in this project, and by which key of the profile they are
 * where they are not: a project that joined before the measure was there has no other way to learn of it.
 */
function coverageLine({ coverageReport, coverageMinimum }: Profile): string {
  return coverageReport === ""
    ? "off      the coverage of the lines that a work adds: `coverageReport` in the profile names no report. Have a command of `verify` write one in LCOV, a file that git ignores, and name it there"
    : `ok       the tests must run ${coverageMinimum}% of the lines that a work adds, by ${coverageReport}`;
}

/**
 * What the `node` pack asks of the repository as it is: pnpm alone, so the lockfile of another package manager, among
 * the tracked files, is named until the project has moved. A project without the pack is told nothing of it.
 */
function nodeLines({ packs }: Profile, tracked: string[]): string[] {
  if (!packs.includes("node")) return [];
  return tracked
    .filter((file) => /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|bun\.lockb?)$/.test(file))
    .map(
      (lockfile) =>
        `old      ${lockfile}: with the \`node\` pack the package manager is pnpm alone. Move the project to it in a work of its own, which the quick lane cannot close since it changes the lockfile (\`pnpm import\` makes the lockfile from npm's or yarn's)`,
    );
}

export function doctor(folder: string, log: Log): void {
  log("On this machine:");
  log(`ok       Node.js ${process.versions.node}`);
  const hasGit = tool(GIT, log);
  tool(GITLEAKS, log);
  tool(OSV, log);

  const root = findProjectRoot(folder);
  if (root === null) {
    log("");
    log(`No ${PROFILE_FILE} at or above ${folder}: no project to look at.`);
    if (!hasGit) throw new Error("git is missing");
    return;
  }
  if (!hasGit) throw new Error("git is missing");

  const tracked = (git(root, "ls-files") ?? "").split("\n");
  const profile = readProfile(root);
  const onGitHub = profile.provider === "github";
  const hasGh = onGitHub && tool(GH, log);

  log("");
  log(`In this project, ${root.replaceAll("\\", "/")}:`);
  log(`ok       ${PROFILE_FILE}`);
  if (profile.verify.length === 0)
    log("missing  the commands that check the project: `verify` in the profile is empty");
  for (const { name, title } of HOOKS) {
    const state = ensureHook(root, name);
    log(hookLine(name, title, state));
    if (state === "not-a-repository") return;
  }
  const machine = machineFolder(root);
  if (machine === null) {
    log("missing  the machine's folder: it is known once a session with the plugin has started in this repository");
  } else {
    log("ok       the machine's folder, where the lessons of this machine are kept");
    log(modelsLine(machine));
  }
  log(coverageLine(profile));
  for (const line of nodeLines(profile, tracked)) log(line);
  if (profile.provider === "none") return;
  // The host is the one place that a session cannot get around, and the one that watches while no session runs: say
  // whether it holds where the plugin can ask it, and what the person sees to where it cannot.
  if (!onGitHub) {
    for (const line of elsewhereLines(profile.defaultBranch)) log(line);
  } else if (hasGh) {
    const ask = (...args: string[]) => spawnSync("gh", ["api", ...args], { cwd: root, encoding: "utf8" });
    const branch = ask(`repos/{owner}/{repo}/branches/${profile.defaultBranch}`, "--jq", ".protected");
    log(protectionLine(profile.defaultBranch, protectionOf(branch)));
    log(alertsLine(alertsOf(ask("repos/{owner}/{repo}/vulnerability-alerts"))));
  }
  const pipelines = tracked.filter(isPipeline).map((file) => readFileSync(join(root, file), "utf8"));
  for (const line of pipelineLine(profile.verify, pipelines)) log(line);
}
