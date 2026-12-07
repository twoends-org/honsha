// `honsha doctor`: says what the plugin finds on this machine and in this project, and for what is missing, what it
// costs and how to install it. It installs nothing: a tool comes onto the machine by the person's hand.

import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { cardProblem, factsProblem, knownPacks, oldFiles, packsFolder, packsHere, readCard } from "../lib/cards.ts";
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
import { HUB_FILE, isFolder } from "../lib/hub.ts";
import { parseTopic, topicProblems } from "../lib/lessons.ts";
import { JUDGING, LEVELS_FILE, readLevels } from "../lib/levels.ts";
import { findProjectRoot, homeFolder, PROFILE_FILE } from "../lib/paths.ts";
import { ensureHook, HOOKS, type HookName, type HookState } from "../lib/git-hooks.ts";
import { readProfile, type Profile } from "../lib/profile.ts";
import type { Log } from "../lib/project.ts";
import { hubLine } from "./hub.ts";
import { hubLessons } from "./lesson.ts";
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
 * The packs that the hub of this machine holds, and what is wrong with the file of what one knows. Nothing where the
 * machine names no hub, or names a folder that is gone: the line of the hub says that already.
 */
function hubPacksLines(folder: string | null): string[] {
  if (folder === null || !isFolder(dirname(folder))) return [];
  const packs = knownPacks(folder);
  if (packs.length === 0) {
    return [
      "off      the packs of the hub: it holds none. A pack is a card, `packs/<name>.md` in the hub, with a name in small letters, digits and hyphens, and beside it what the pack knows of a repository, `packs/<name>.json`",
    ];
  }
  const at = (file: string): string => join(folder, file).replaceAll("\\", "/");
  const wrong = packs.flatMap((pack) => {
    const card = cardProblem(readCard(pack, folder));
    const facts = factsProblem(pack, folder);
    return [
      ...(card === null ? [] : [`wrong    the card of the pack \`${pack}\`: ${card} (${at(`${pack}.md`)})`]),
      ...(facts === null
        ? []
        : [`wrong    ${facts}: until it is corrected the pack knows nothing of a repository (${at(`${pack}.json`)})`]),
    ];
  });
  return [`ok       the packs of the hub: ${packs.join(", ")}`, ...wrong];
}

/**
 * The topics of the hub's lessons, and what is wrong with the file of one: a hand may write or rewrite it, and then
 * no command has checked it. Nothing where the hub's own line says that there is no hub to read.
 */
function hubLessonsLines(home: string): string[] {
  const held = hubLessons(home);
  if (held === null) return [];
  if (held.topics.length === 0) {
    return [
      "off      the lessons of the hub: it holds none. They are written in the hub's own repository, never from another project: a topic is a file, `lessons/<topic>.md`, with a name in small letters, digits and hyphens, that holds its title, `# Lessons: <topic>`, then each lesson as a `## ` heading and three lines, `- Symptom: `, `- Cause: ` and `- Do: `",
    ];
  }
  const wrong = held.topics.flatMap(({ topic, text }) =>
    topicProblems(text).map(
      (problem) =>
        `wrong    the hub's lessons of \`${topic}\`: ${problem} (${join(held.folder, `${topic}.md`).replaceAll("\\", "/")})`,
    ),
  );
  const named = held.topics.map(({ topic, text }) => `${topic} (${parseTopic(text).length})`);
  return [`ok       the lessons of the hub: ${named.join(", ")}`, ...wrong];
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
  const packs = packsFolder(home);
  for (const line of hubPacksLines(packs)) log(line);
  for (const line of hubLessonsLines(home)) log(line);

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
  log(coverageLine(profile));
  // A pack that the profile names and this machine lacks stops nothing, and is said.
  const { found, absent } = packsHere(profile.packs, packs);
  for (const pack of absent) {
    log(
      `missing  the pack \`${pack}\`, which the profile names: not found on this machine. Its card is read by nobody here, and the work goes on without it`,
    );
  }
  // What a pack of the project asks of the repository as it is: the pack says it, and a project without it hears nothing.
  for (const line of oldFiles(found, tracked, packs)) log(`old      ${line}`);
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
