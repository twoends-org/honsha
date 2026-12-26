// `honsha doctor`: says what the plugin finds on this machine and in this project, and for what is missing, what it
// costs and how to install it. Each module that is on gives its own lines. It installs no tool, which comes onto the
// machine by the person's hand, and it places the plugin's git hooks where they are missing or old, as the start of a
// session does. `honsha doctor --read-only` says the same and writes nothing in the project: a hook that the other would
// place it says is missing or old.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { dayOf } from "../../base/days.ts";
import {
  dropHooksOff,
  elsewhereWords,
  ensureHook,
  type FoundHook,
  hooksFolder,
  hooksPlace,
  OLD_HELD,
  type SeenHook,
  seenHook,
  shownTemplate,
  unmoved,
  UNPLACED,
} from "../../base/git-hooks.ts";
import { git } from "../../base/git.ts";
import { askPublished, updateWith } from "../../base/newer.ts";
import { findProjectRoot, homeFolder, installed, noProfileAt, PLUGIN_ROOT, PROFILE_FILE } from "../../base/paths.ts";
import { type Log, projectAt } from "../../base/project.ts";
import { allModules, modulesOffIn, modulesOn } from "../../base/registry.ts";
import { GIT, installHint, isTooOld, type Tool, toolVersion } from "../../base/tools.ts";
import { slashes } from "../../base/text.ts";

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

/**
 * `where` is where git looks for the hooks, which the lines of a folder that `core.hooksPath` names show as a name is
 * shown, on one line whatever it holds; it is empty where the value is.
 */
function hookLine(name: string, title: string, state: FoundHook | SeenHook, where: string): string {
  const { folder, looks, off, unread, chmod } = elsewhereWords(name, where);
  const mode = `give it git's mode with ${chmod}`;
  const placedBy = "`honsha doctor` places the plugin's, and so does the start of a session";
  const lines: Record<FoundHook | SeenHook, string> = {
    none: `missing  ${title}: no ${name} hook is there. ${placedBy}`,
    old: `old      ${title}: the hook there is not the plugin's of today. ${placedBy}`,
    placed: `ok       ${title}, which was missing and is now in place`,
    updated: `ok       ${title}, which was old and is now the plugin's`,
    current: `ok       ${title}`,
    foreign: `missing  ${title}: the repository has a ${name} hook of its own, which the plugin does not touch. \`honsha init\` says what the person can choose`,
    "foreign-unmoved": `missing  ${title}: ${unmoved(name)}. Tell the person`,
    unplaced: `missing  ${title}: ${UNPLACED}. Tell the person`,
    "old-held": `old      ${title}: ${OLD_HELD}. Tell the person`,
    "elsewhere-current": `ok       ${title}, in \`${folder}\` (\`core.hooksPath\`)`,
    "elsewhere-old": `old      ${title}: \`${folder}/${name}\` is a copy of the plugin's hook that is not its text of today, or that git cannot run. Copy \`${shownTemplate(name)}\` over it as a file that can be run, and where git tracks the folder, as a change of the project, ${mode}`,
    "elsewhere-none": `missing  ${title}: ${looks}, where the plugin writes nothing, and no ${name} hook is there. Copy \`${shownTemplate(name)}\` there under that name, as a file that can be run, and where git tracks the folder ${mode}`,
    "elsewhere-own": `unknown  whether ${title} runs: ${looks}, and the ${name} hook there is not the plugin's. \`honsha init\` says what the person can choose`,
    "elsewhere-unread": `unknown  whether ${title} runs: ${unread}`,
    "elsewhere-off": `missing  ${title}: ${off}. Where git looks for them is the person's to say`,
    "not-a-repository": "missing  a git repository: the folder holds a profile and no repository",
  };
  return lines[state];
}

/**
 * Which commit of the plugin runs, and from which folder. Where the folder holds a repository of its own, a clone as
 * in development, its git says, and whether it holds changes not committed; elsewhere the folder's name, which Claude
 * Code gives the copy that it installs, with no `.git`. A repository that holds the folder is not the plugin's: git
 * reads the folder's own `.git` alone, which it would pass over for one above where it is no repository. What git
 * cannot say is said as unknown, never taken for an answer: a git that cannot be started leaves the commit unknown,
 * and the line of git that follows says that it is missing; a status that fails leaves the changes unknown.
 */
function pluginLine(plugin: string): string {
  const where = slashes(plugin);
  if (!existsSync(join(plugin, ".git"))) {
    const copy = installed(plugin);
    return copy !== null
      ? `ok       the plugin runs at commit ${copy.commit}, from ${where}`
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

/** Whether a newer version is published than the copy that runs: nothing where a clone runs, which is updated by hand. */
function newerLines(today: string, plugin: string, home: string, ask?: (address: string) => string | null): string[] {
  const found = askPublished(today, plugin, home, ask);
  if (found === null || found.newer === null) return [];
  if (found.newer === undefined)
    return ["unknown  whether a newer version of the plugin is published: its repository did not answer"];
  return [
    `old      the plugin: a newer version is published, at commit ${found.newer.slice(0, 12)}. Update: ${updateWith(found.copy)}`,
  ];
}

/** `writes` is whether it may place the git hooks: without, it changes nothing in the project. */
export function doctor(
  folder: string,
  log: Log,
  writes = true,
  home = homeFolder(),
  today = dayOf(new Date()),
  plugin = PLUGIN_ROOT,
  ask?: (address: string) => string | null,
): void {
  const root = findProjectRoot(folder);
  log("On this machine:");
  log(pluginLine(plugin));
  for (const line of newerLines(today, plugin, home, ask)) log(line);
  log(`ok       Node.js ${process.versions.node}`);
  const hasGit = tool(GIT, log);
  if (root !== null && !hasGit) throw new Error("git is missing");
  // A profile that cannot be read hides nothing of the machine: every module says its own, and the project's lines
  // then say what is wrong with it.
  const project = root === null ? null : read(() => projectAt(folder));
  const on = project === null || "why" in project ? allModules() : modulesOn(project.profile);
  for (const each of on.flatMap(({ tools }) => tools ?? [])) tool(each, log);
  for (const line of on.flatMap((module) => module.doctor?.machine?.(home) ?? [])) log(line);

  log("");
  if (project === null || root === null) {
    // Other programs read this sentence, as "What other programs read" in docs/project/architecture.md says.
    log(`No project to look at: ${noProfileAt(slashes(folder))}.`);
    if (!hasGit) throw new Error("git is missing");
    return;
  }
  if ("why" in project) throw new Error(project.why);
  log(`In this project, ${slashes(root)}:`);
  log(`ok       ${PROFILE_FILE}`);
  for (const { name, title, without } of modulesOffIn(project.profile))
    log(`off      the module \`${name}\` (${title}): without it ${without}`);
  const place = hooksPlace(root);
  const hooksAt = hooksFolder(root, place) ?? "";
  if (writes) dropHooksOff(project, place);
  for (const { name, title } of on.flatMap(({ gitHooks }) => gitHooks ?? [])) {
    const state = writes ? ensureHook(root, name, undefined, place) : seenHook(root, name, place);
    log(hookLine(name, title, state, hooksAt));
    if (state === "not-a-repository") return;
  }
  for (const line of on.flatMap((module) => module.doctor?.project?.(project, today) ?? [])) log(line);
}

function read<Read>(reading: () => Read): Read | { why: string } {
  try {
    return reading();
  } catch (error) {
    return { why: error instanceof Error ? error.message : String(error) };
  }
}
