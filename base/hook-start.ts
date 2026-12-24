// The SessionStart hook: what it prints is the session's start context. Outside a project that has joined it prints
// nothing. An error ends it with code 1, which the platform shows before it starts the session all the same.
import { startContext } from "./context.ts";
import { dayOf } from "./days.ts";
import { dropHooksOff, ensureHook, hooksOf, hooksPass, hooksPlace } from "./git-hooks.ts";
import { git } from "./git.ts";
import { readInput } from "./hook.ts";
import { newerAtStart } from "./newer.ts";
import { findProjectRoot } from "./paths.ts";
import { type Project, projectAt } from "./project.ts";
import { modulesOn } from "./registry.ts";

import { isatty } from "node:tty";

/** What the platform gives the hook, or nothing when it is started by hand or its input cannot be read. */
function given(): Record<string, unknown> {
  // Asked of the descriptor: `process.stdin` would open it, and a pipe so opened may refuse a read that has to wait.
  return isatty(0) ? {} : (readInput() ?? {});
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
    return `# Honsha\n\nThis repository's profile cannot be read, so the plugin is not loaded. Tell the person: ${error instanceof Error ? error.message : String(error)}\n`;
  }
  const place = hooksPlace(root);
  dropHooksOff(project, place);
  // Where the hooks do nothing none is placed, and none is missing: `init` and the doctor say so.
  const wanted = hooksPass(root) === null ? hooksOf(modulesOn(project.profile)) : [];
  const missing = wanted.filter(({ name }) =>
    ["elsewhere-none", "elsewhere-off", "foreign", "foreign-unmoved", "unplaced"].includes(
      ensureHook(root, name, undefined, place),
    ),
  );
  const said = missing.map(({ title }) => `- Not in place here: ${title}. \`honsha doctor\` says why.\n`);
  const today = dayOf(new Date());
  // A session that shortens what it holds goes on, and was told at its start.
  const newer = source === "compact" ? "" : newerAtStart(today);
  return startContext(project, today) + said.join("") + newer;
}

try {
  process.stdout.write(start());
} catch (error) {
  process.stderr.write(`honsha: the start hook failed: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
