// The SessionStart hook: what it prints is the session's start context. Outside a project that has joined it prints
// nothing. An error ends it with code 1, which the platform shows before it starts the session all the same.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isatty } from "node:tty";
import { lessonTopics } from "./commands/lesson.ts";
import { dayOf } from "./lib/assessment.ts";
import { startContext } from "./lib/context.ts";
import { findProjectRoot, PLUGIN_ROOT } from "./lib/paths.ts";
import { ensureHook } from "./lib/git-hooks.ts";
import { readProfile, type Profile } from "./lib/profile.ts";
import { lastReports } from "./lib/reports.ts";

/** The folder that the platform names in the hook's input, or the current one when the hook is started by hand. */
function sessionFolder(): string {
  // Asked of the descriptor: `process.stdin` would open it, and a pipe so opened may refuse a read that has to wait.
  if (isatty(0)) return process.cwd();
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
  ensureHook(root, "pre-commit");
  return startContext({
    profile,
    principles: readFileSync(join(PLUGIN_ROOT, "core", "first-principles.md"), "utf8"),
    guard,
    lessons: guard === "not-a-repository" ? { project: [], machine: [], hub: [] } : lessonTopics(root),
    assessment: { reports: lastReports(root, profile.defaultBranch), today: dayOf(new Date()) },
  });
}

try {
  process.stdout.write(start());
} catch (error) {
  process.stderr.write(`honsha: the start hook failed: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
