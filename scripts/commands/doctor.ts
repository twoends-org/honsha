// `honsha doctor`: says what the plugin finds on this machine and in this project, and for what is missing, what it
// costs and how to install it. It installs nothing: a tool comes onto the machine by the person's hand.

import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { oldFiles } from "../lib/cards.ts";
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
import { HUB_FILE } from "../lib/hub.ts";
import { JUDGING, LEVELS_FILE, readLevels } from "../lib/levels.ts";
import { findProjectRoot, homeFolder, PROFILE_FILE } from "../lib/paths.ts";
import { ensureHook, HOOKS, type HookName, type HookState } from "../lib/git-hooks.ts";
import { readProfile, type Profile } from "../lib/profile.ts";
import { machineFolder, type Log } from "../lib/project.ts";
import { hubLine } from "./hub.ts";
import { settingLine } from "./levels.ts";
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

/** Which model and effort the plugin's reviewers and assessors run on here, and the command that gives them another. */
function levelsLine(home: string): string {
  const setting = readLevels(home)[JUDGING] ?? {};
  return `ok       the reviewers and assessors run on ${settingLine(setting)}: \`honsha levels set ${JUDGING} model|effort <name>\` gives them another`;
}

/** A line that reads a file of the plugin's folder in the person's home, or what is wrong with that file. */
function orWrong(line: () => string, file: string): string {
  try {
    return line();
  } catch (error) {
    return `wrong    ${error instanceof Error ? error.message : String(error)} (${file.replaceAll("\\", "/")})`;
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

export function doctor(folder: string, log: Log, home = homeFolder()): void {
  log("On this machine:");
  log(`ok       Node.js ${process.versions.node}`);
  const hasGit = tool(GIT, log);
  tool(GITLEAKS, log);
  tool(OSV, log);
  log(orWrong(() => levelsLine(home), join(home, LEVELS_FILE)));
  log(orWrong(() => hubLine(home), join(home, HUB_FILE)));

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
  log(
    machineFolder(root) === null
      ? "missing  the machine's folder: it is known once a session with the plugin has started in this repository"
      : "ok       the machine's folder, where the lessons of this machine are kept",
  );
  log(coverageLine(profile));
  // What a pack of the project asks of the repository as it is: the pack says it, and a project without it hears nothing.
  for (const line of oldFiles(profile.packs, tracked)) log(`old      ${line}`);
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
