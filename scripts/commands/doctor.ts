// `honsha doctor`: says what the plugin finds on this machine and in this project, and for what is missing, what it
// costs and how to install it. It installs nothing: a tool comes onto the machine by the person's hand.

import { spawnSync } from "../lib/programs.ts";
import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { ageOf, dayOf, standingsOf } from "../lib/assessment.ts";
import { git, hasBranch, mustGitNames } from "../lib/git.ts";
import {
  alertsLine,
  alertsOf,
  alertsWhereNotFound,
  elsewhereLines,
  isPipeline,
  pipelineLine,
  protectionLine,
  protectionOf,
} from "../lib/host.ts";
import { HUB_FILE } from "../lib/hub.ts";
import { parseTopic, topicProblems } from "../lib/lessons.ts";
import { JUDGING, LEVELS_FILE, readLevels } from "../lib/levels.ts";
import { findProjectRoot, homeFolder, PLUGIN_ROOT, PROFILE_FILE } from "../lib/paths.ts";
import { ensureHook, type FoundHook, HOOKS, type HookName } from "../lib/git-hooks.ts";
import { readProfile, type Profile } from "../lib/profile.ts";
import type { Log } from "../lib/project.ts";
import { lastReports } from "../lib/reports.ts";
import { shownName } from "../lib/review.ts";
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

function hookLine(name: HookName, title: string, state: FoundHook): string {
  const lines: Record<FoundHook, string> = {
    placed: `ok       ${title}, which was missing and is now in place`,
    updated: `ok       ${title}, which was old and is now the plugin's`,
    current: `ok       ${title}`,
    foreign: `missing  ${title}: the repository has a ${name} hook of its own, which the plugin does not touch. \`honsha init\` says what the person can choose`,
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

const days = (count: number): string => `${count} ${count === 1 ? "day" : "days"}`;

/**
 * How the last assessment of each kind stands on a day: current, past the days that the profile gives it, or not
 * there. The start of a session names the ones that are due, to that session alone; this is said with no session, by
 * the same reports. A report dated after the day is no age to count from: the clock of the machine that made it was
 * ahead, or a hand wrote the date.
 */
function assessmentLines(root: string, profile: Profile, today: string): string[] {
  return standingsOf(profile, lastReports(root, profile.defaultBranch)).map((standing) => {
    const what = `the ${standing.kind} assessment`;
    const age = ageOf(standing, today);
    if (age === null) {
      return `missing  ${what}: the project holds no report of one. \`/honsha:assessment\` starts one, in a session`;
    }
    if (age < 0) return `wrong    ${what}: its report is dated ${days(-age)} after today`;
    const stands = `${what} is ${days(age)} old, and current for ${standing.days}`;
    return age < standing.days
      ? `ok       ${stands}`
      : `old      ${stands}: \`/honsha:assessment\` starts another, in a session`;
  });
}

/** The name that Claude Code gives the folder of the copy of a plugin that it installs: the commit's first hex digits. */
const COMMIT_NAME = /^[0-9a-f]{7,40}$/;

/**
 * Which commit of the plugin runs, and from which folder. Where the folder holds a repository of its own, a clone as
 * in development, its git says, and whether it holds changes not committed; elsewhere the folder's name, which Claude
 * Code gives the copy that it installs, with no `.git`. A repository that holds the folder is not the plugin's: git
 * reads the folder's own `.git` alone, which it would pass over for one above where it is no repository. What git
 * cannot say is said as unknown, never taken for an answer: a git that cannot be started leaves the commit unknown,
 * and the line of git that follows says that it is missing; a status that fails leaves the changes unknown.
 */
function pluginLine(plugin: string): string {
  const where = plugin.replaceAll("\\", "/");
  if (!existsSync(join(plugin, ".git"))) {
    const name = basename(plugin);
    return COMMIT_NAME.test(name)
      ? `ok       the plugin runs at commit ${name}, from ${where}`
      : `unknown  which commit of the plugin runs, from ${where}: its folder is named by no commit and holds no repository of its own`;
  }
  /** What git answers, null where it ends with an error, or undefined where it cannot be started, which git() throws. */
  const asked = (...args: string[]): string | null | undefined => {
    try {
      return git(plugin, "--git-dir=.git", "--work-tree=.", ...args);
    } catch {
      return undefined;
    }
  };
  const commit = asked("rev-parse", "--short=12", "HEAD");
  if (commit === undefined) return `unknown  which commit of the plugin runs, from ${where}: git could not be started`;
  if (commit === null)
    return `unknown  which commit of the plugin runs, from ${where}: git reads no commit in the folder's own .git`;
  const runs = `ok       the plugin runs at commit ${commit}, from its clone ${where}`;
  // The clone's own configuration may name `core.fsmonitor`, a program that every status runs: here git runs it not.
  // A clean filter that the configuration names, for files that the attributes give it, still runs where the status
  // reads a file whose stat data has changed: the doctor is as safe as the clone's `.git` is, and no safer.
  const status = asked("-c", "core.fsmonitor=false", "--no-optional-locks", "status", "--porcelain");
  if (typeof status !== "string")
    return `${runs}, and whether it holds changes not committed is unknown: git status failed`;
  return status === "" ? runs : `${runs}, with changes not committed`;
}

export function doctor(
  folder: string,
  log: Log,
  home = homeFolder(),
  today = dayOf(new Date()),
  plugin = PLUGIN_ROOT,
): void {
  log("On this machine:");
  log(pluginLine(plugin));
  log(`ok       Node.js ${process.versions.node}`);
  const hasGit = tool(GIT, log);
  tool(GITLEAKS, log);
  tool(OSV, log);
  log(orWrong(() => levelsLine(home), join(home, LEVELS_FILE)));
  log(orWrong(() => hubLine(home), join(home, HUB_FILE)));
  for (const line of hubLessonsLines(home)) log(line);

  const root = findProjectRoot(folder);
  if (root === null) {
    log("");
    log(`No ${PROFILE_FILE} at or above ${folder.replaceAll("\\", "/")}: no project to look at.`);
    if (!hasGit) throw new Error("git is missing");
    return;
  }
  if (!hasGit) throw new Error("git is missing");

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
  // The guards protect the branch that the profile names: one that is not there, in a repository that has a commit,
  // is a name written wrong, or `main` where the profile names none and the repository calls it otherwise.
  if (git(root, "rev-parse", "--verify", "--quiet", "HEAD") !== null && !hasBranch(root, profile.defaultBranch)) {
    log(
      `wrong    the default branch: \`${profile.defaultBranch}\` is not a branch of this repository, and it is the one that the guards protect. Correct \`defaultBranch\` in ${PROFILE_FILE}`,
    );
  }
  log(coverageLine(profile));
  for (const line of assessmentLines(root, profile, today)) log(line);
  if (profile.provider === "none") return;
  // The host is the one place that a session cannot get around, and the one that watches while no session runs: say
  // whether it holds where the plugin can ask it, and what the person sees to where it cannot.
  if (!onGitHub) {
    for (const line of elsewhereLines(profile.defaultBranch)) log(line);
  } else if (hasGh) {
    const ask = (...args: string[]) => spawnSync("gh", ["api", ...args], { cwd: root, encoding: "utf8" });
    const branch = ask(`repos/{owner}/{repo}/branches/${profile.defaultBranch}`, "--jq", ".protected");
    log(protectionLine(profile.defaultBranch, protectionOf(branch)));
    // GitHub answers "not found" for alerts that are off, and to a user who does not administer the repository: only
    // an administrator reads that setting, so the user's rights say which.
    const alerts = alertsOf(ask("repos/{owner}/{repo}/vulnerability-alerts"));
    if (alerts !== "not found") log(alertsLine(alerts));
    else log(alertsLine(alertsWhereNotFound(ask("repos/{owner}/{repo}", "--jq", ".permissions.admin"))));
  }
  // A pipeline that git tracks may be missing from the working folder: removed and the removal not committed, or left
  // out by a sparse checkout. It is named, not read: whether it runs the checks is not known.
  const tracked = mustGitNames(root, "ls-files").filter(isPipeline);
  const held = tracked.filter((file) => existsSync(join(root, file)));
  const pipelines = held.map((file) => readFileSync(join(root, file), "utf8"));
  const unread = tracked.filter((file) => !held.includes(file)).map(shownName);
  for (const line of pipelineLine(profile.verify, pipelines, unread)) log(line);
}
