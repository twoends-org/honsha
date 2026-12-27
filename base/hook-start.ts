// The SessionStart hook: what it prints is the session's start context. Outside a project that has joined it prints
// nothing. An error ends it with code 1, which the platform shows before it starts the session all the same.
import { startContext } from "./context.ts";
import { dayOf } from "./days.ts";
import { dropHooksOff, ensureHook, hooksOf, type HooksPlace, hooksPlace } from "./git-hooks.ts";
import { git } from "./git.ts";
import { readInput } from "./hook.ts";
import type { Module } from "./module.ts";
import { newerAtStart } from "./newer.ts";
import { findProjectRoot } from "./paths.ts";
import { type Project, projectAt, UnknownDefault } from "./project.ts";
import { allModules, modulesOn } from "./registry.ts";

import { isatty } from "node:tty";

/** What the platform gives the hook, or nothing when it is started by hand or its input cannot be read. */
function given(): Record<string, unknown> {
  // Asked of the descriptor: `process.stdin` would open it, and a pipe so opened may refuse a read that has to wait.
  return isatty(0) ? {} : (readInput() ?? {});
}

/** Places the hooks of these modules in git's folder, and gives a line for each that is not in place there. */
function placeHooks(root: string, modules: Module[], place: HooksPlace): string {
  return hooksOf(modules)
    .filter(({ name }) =>
      ["elsewhere-none", "foreign", "foreign-unmoved", "unplaced"].includes(ensureHook(root, name, undefined, place)),
    )
    .map(({ title }) => `- Not in place here: ${title}. \`honsha doctor\` says why.\n`)
    .join("");
}

function start(): string {
  const { cwd, source } = given();
  const root = findProjectRoot(typeof cwd === "string" && cwd !== "" ? cwd : process.cwd());
  if (root === null) return "";
  if (git(root, "rev-parse", "--git-dir") === null)
    return "# Honsha\n\nThis folder holds a `honsha.json` and is not a git repository, so the plugin does nothing in it: tell the person.\n";
  let project: Project;
  try {
    project = projectAt(root);
  } catch (error) {
    // The guards hold meanwhile, git's hooks among them: once it is known, those of a module that is off are taken away.
    const left = error instanceof UnknownDefault ? placeHooks(root, allModules(), hooksPlace(root)) : "";
    return `# Honsha\n\nThe plugin is not loaded in this repository. Tell the person: ${error instanceof Error ? error.message : String(error)}\n${left}`;
  }
  const place = hooksPlace(root);
  dropHooksOff(project, place);
  const left = placeHooks(root, modulesOn(project.profile), place);
  const today = dayOf(new Date());
  // A session that shortens what it holds goes on, and was told at its start.
  const newer = source === "compact" ? "" : newerAtStart(today);
  return startContext(project, today) + left + newer;
}

try {
  process.stdout.write(start());
} catch (error) {
  process.stderr.write(`honsha: the start hook failed: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
