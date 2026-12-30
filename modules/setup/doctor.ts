// `honsha doctor`: says what the plugin finds on this machine and in this project, and places the git hooks that are
// missing or old; it installs no tool. With `--read-only` it writes nothing in the project, and with `--json` it says
// one object, for another program. With `--project` it leaves the machine out, and with `--without-host` it asks the
// repository's host nothing.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { dayOf } from "../../base/days.ts";
import {
  dropHooksOff,
  ensureHook,
  type FoundHook,
  hooksFolder,
  hooksPlace,
  type SeenHook,
  seenHook,
} from "../../base/git-hooks.ts";
import { git } from "../../base/git.ts";
import { askPublished, updateWith } from "../../base/newer.ts";
import { findProjectRoot, homeFolder, installed, PLUGIN_ROOT, PROFILE_FILE } from "../../base/paths.ts";
import { type Log, projectAt } from "../../base/project.ts";
import { allModules, modulesOffIn, modulesOn } from "../../base/registry.ts";
import { type Report, reported } from "../../base/report.ts";
import { GIT, installHint, isTooOld, type Tool, toolVersion } from "../../base/tools.ts";
import { slashes } from "../../base/text.ts";
import { elsewhereWords, OLD_HELD, unmoved, UNPLACED } from "./hook-words.ts";
import { NOTHING_ASKED, withoutGivenUp } from "./standard.ts";

function tool(each: Tool, say: Report["say"]): boolean {
  const version = toolVersion(each);
  const said = (line: string): void => say({ line, about: "tool", name: each.name, version });
  if (version === null) said(`missing  ${each.name}: without it ${each.without}. Install: ${installHint(each)}`);
  else if (each.oldest !== undefined && isTooOld(version, each.oldest))
    said(
      `old      ${each.name} ${version}: the plugin needs ${each.oldest.join(".")} or later. Update: ${installHint(each)}`,
    );
  else said(`ok       ${each.name} ${version}`);
  return version !== null;
}

function hookLine(name: string, title: string, state: FoundHook | SeenHook, hooksAt: string): string {
  const { folder, none, own } = elsewhereWords(name, hooksAt);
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
    "elsewhere-current": `ok       ${title}, in ${folder}`,
    "elsewhere-none": `missing  ${title}: ${none}`,
    "elsewhere-own": `unknown  whether ${title} runs: ${own}`,
    "not-a-repository": "missing  a git repository: the folder holds a profile and no repository",
  };
  return lines[state];
}

/**
 * Claude Code names the folder of the copy that it installs by its commit; a clone, as in development, is asked of its
 * own `.git`. That one is named to git, which would pass over one that is no repository and answer for a repository
 * above it, which is not the plugin's.
 */
function pluginLine(plugin: string): string {
  const where = slashes(plugin);
  if (!existsSync(join(plugin, ".git"))) {
    const copy = installed(plugin);
    return copy !== null
      ? `ok       the plugin runs at commit ${copy.commit}, from ${where}`
      : `unknown  which commit of the plugin runs, from ${where}: its folder is named by no commit and holds no repository of its own`;
  }
  /** Null where git ends with an error, undefined where it cannot be started. */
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
  // A clean filter that the clone's configuration names can still run: the doctor is as safe as the clone's `.git` is.
  const status = asked("--no-optional-locks", "status", "--porcelain");
  if (typeof status !== "string")
    return `${runs}, and whether it holds changes not committed is unknown: git status failed`;
  return status === "" ? runs : `${runs}, with changes not committed`;
}

/** None for a clone, which is updated by hand. */
function newerLines(today: string, plugin: string, home: string, ask?: (address: string) => string | null): string[] {
  const found = askPublished(today, plugin, home, ask);
  if (found === null || found.newer === null) return [];
  if (found.newer === undefined)
    return ["unknown  whether a newer version of the plugin is published: its repository did not answer"];
  return [
    `old      the plugin: a newer version is published, at commit ${found.newer.slice(0, 12)}. Update: ${updateWith(found.copy)}`,
  ];
}

interface Options {
  /** Whether it may place the git hooks: without, it changes nothing in the project. */
  writes?: boolean;
  looksAtMachine?: boolean;
  asksHost?: boolean;
  json?: boolean;
  home?: string;
  today?: string;
  plugin?: string;
  ask?: (address: string) => string | null;
}

export const doctor = (folder: string, log: Log, { json = false, ...options }: Options = {}): void =>
  reported(log, json, (report) => look(folder, report, options));

/** The plugin's own lines, with those of what it cannot run without. Gives whether git is there. */
function saysPlugin(say: Report["say"], newer: string[], plugin: string): boolean {
  for (const line of [pluginLine(plugin), ...newer]) say({ line, about: "plugin" });
  const node = process.versions.node;
  say({ line: `ok       Node.js ${node}`, about: "tool", name: "Node.js", version: node });
  return tool(GIT, say);
}

function look(
  folder: string,
  report: Report,
  {
    writes = true,
    looksAtMachine = true,
    asksHost = true,
    home = homeFolder(),
    today = dayOf(new Date()),
    plugin = PLUGIN_ROOT,
    ask,
  }: Omit<Options, "json">,
): void {
  const { say } = report;
  const root = findProjectRoot(folder);
  if (looksAtMachine) report.machine();
  // Where the machine is not looked at, git itself says that it cannot be started.
  const hasGit = !looksAtMachine || saysPlugin(say, newerLines(today, plugin, home, ask), plugin);
  if (root !== null && !hasGit) throw new Error("git is missing");
  // Where the profile cannot be read, every module still says its lines on the machine, before the error ends the run.
  const project = root === null ? null : read(() => projectAt(folder));
  const on = project === null || "why" in project ? allModules() : modulesOn(project.profile);
  if (looksAtMachine) {
    for (const each of on.flatMap(({ tools }) => tools ?? [])) tool(each, say);
    for (const line of on.flatMap((module) => module.doctor?.machine?.(home) ?? [])) say(line);
  }

  if (project === null || root === null) {
    report.nowhere(folder);
    if (!hasGit) throw new Error("git is missing");
    return;
  }
  if ("why" in project) throw new Error(project.why);
  report.project(root);
  say(`ok       ${PROFILE_FILE}`);
  for (const { name, title, without } of modulesOffIn(project.profile))
    say({ line: `off      the module \`${name}\` (${title}): without it ${without}`, about: "module", name });
  const place = hooksPlace(root);
  const hooksAt = hooksFolder(root, place) ?? "";
  if (writes) dropHooksOff(project, place);
  for (const { name, title } of on.flatMap(({ gitHooks }) => gitHooks ?? [])) {
    const state = writes ? ensureHook(root, name, undefined, place) : seenHook(root, name, place);
    say(hookLine(name, title, state, hooksAt));
    if (state === "not-a-repository") return;
  }
  const lines = withoutGivenUp(
    on.flatMap((module) => module.doctor?.project?.(project, today, asksHost) ?? []),
    project,
  );
  for (const line of lines) say(line);
  if (lines.some((line) => typeof line !== "string" && line.about === "standard" && !/^(ok|off) /.test(line.line)))
    report.note(NOTHING_ASKED);
}

function read<Read>(reading: () => Read): Read | { why: string } {
  try {
    return reading();
  } catch (error) {
    return { why: error instanceof Error ? error.message : String(error) };
  }
}
