// The SessionStart hook: what it prints is the session's start context. Outside a project that has joined it prints
// nothing. An error ends it with code 1, which the platform shows before it starts the session all the same.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { lessonTopics } from "./commands/lesson.ts";
import { dayOf, KIND, type Kind } from "./lib/assessment.ts";
import { startContext } from "./lib/context.ts";
import { findProjectRoot, PLUGIN_ROOT } from "./lib/paths.ts";
import { ensureHook } from "./lib/git-hooks.ts";
import { recordMachineFolder } from "./lib/project.ts";
import { readProfile, type Profile } from "./lib/profile.ts";

/** The folder that the platform names in the hook's input, or the current one when the hook is started by hand. */
function sessionFolder(): string {
  if (process.stdin.isTTY) return process.cwd();
  try {
    const input: unknown = JSON.parse(readFileSync(0, "utf8"));
    const folder = (input as { cwd?: unknown } | null)?.cwd;
    if (typeof folder === "string" && folder !== "") return folder;
  } catch {
    // No input, or one that is not JSON: the current folder is the best answer left.
  }
  return process.cwd();
}

function start(): string {
  const root = findProjectRoot(sessionFolder());
  if (root === null) return "";
  let profile: Profile;
  try {
    profile = readProfile(root);
  } catch (error) {
    return `# Honsha\n\nThis repository's profile cannot be read, so the Honsha workflow is not loaded. Tell the person: ${(error as Error).message}\n`;
  }
  const guard = ensureHook(root, "pre-push");
  ensureHook(root, "commit-msg");
  const report = (kind: Kind): string | null => {
    const file = join(root, KIND[kind].report);
    return existsSync(file) ? readFileSync(file, "utf8") : null;
  };
  const machine = machineData();
  if (guard !== "not-a-repository" && machine !== null) recordMachineFolder(root, machine);
  return startContext({
    profile,
    principles: readFileSync(join(PLUGIN_ROOT, "core", "first-principles.md"), "utf8"),
    guard,
    lessons: guard === "not-a-repository" ? { project: [], machine: [] } : lessonTopics(root),
    assessment: { reports: { security: report("security"), quality: report("quality") }, today: dayOf(new Date()) },
  });
}

/**
 * The plugin's own folder on this machine, which the platform gives as the hook's argument and in its environment. An
 * argument that the platform did not fill in still opens with `${`.
 */
function machineData(): string | null {
  const given = [process.argv[2], process.env.CLAUDE_PLUGIN_DATA].find(
    (value) => value !== undefined && value !== "" && !value.startsWith("${"),
  );
  return given ?? null;
}

try {
  process.stdout.write(start());
} catch (error) {
  process.stderr.write(`honsha: the start hook failed: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
