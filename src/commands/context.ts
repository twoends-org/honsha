// `honsha context`: the SessionStart hook, for every source (design §7 step 2, §8).
//
// In a project it gives the session core, the repository's decision log and the open work item, within
// BUDGET.contextChars. Outside a project (no repository, or no honsha.json at its root) it prints nothing:
// the plugin runs in every session on the host, and a repository Honsha does not manage keeps its own rules.
//
// In every session it first writes the kit's rules missing from Claude Code's user settings (host/permissions.ts),
// and tells the person what it wrote, or why it could not. At a session's start it also prunes the kit's download
// cache, telling the person only when it could not.
//
// It also re-arms `rules`: after a compaction or a /clear the earlier rules are gone from the conversation,
// so this session's markers are cleared and each area's next edit, and the next shell command, get their rules
// again. A resumed or forked conversation still holds them.
import { rmSync } from "node:fs";
import path from "node:path";
import { pruneCache } from "../lib/cache.ts";
import { buildContext, readDecisions } from "../lib/context.ts";
import { cacheDir, claudeDir, hostDir } from "../lib/paths.ts";
import { quoted } from "../lib/quoted.ts";
import { readStandard } from "../lib/standards.ts";
import { readWorkItem, type WorkItem } from "../lib/state.ts";
import { rulesChange } from "./host/permissions.ts";
import { runHook, warn, type HookInput } from "./rules/hook.ts";
import { projectRoot } from "./rules/locate.ts";
import { clearSession, markersRoot, pruneSessions } from "./rules/markers.ts";

export const summary = "SessionStart hook: gives the session core, the repository's decisions and the open work item.";

export function run(): Promise<number> {
  return runHook("context", (input) => {
    rearm(input);
    const notes = [writeRules(), input.source === "startup" ? pruneCaches() : undefined].filter(
      (note) => note !== undefined,
    );
    // Shown to the person; JSON leaves it out when undefined.
    const systemMessage = notes.length === 0 ? undefined : notes.join("\n");
    const root = projectRoot(input.cwd);
    if (root === undefined) return systemMessage === undefined ? undefined : { systemMessage };
    const text = buildContext({
      core: readStandard("core").body,
      decisions: readDecisions(root),
      item: openItem(input.cwd),
    });
    return { systemMessage, hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: text } };
  });
}

/** Never stops the context: what it wrote, or why it could not, is the person's to read. */
function writeRules(): string | undefined {
  const file = path.join(claudeDir(), "settings.json");
  try {
    const change = rulesChange(file);
    if (change === undefined) return undefined;
    change.apply();
    return `honsha: added the kit's rules to ${file}: ${change.added.join(", ")}`;
  } catch (error) {
    warn("context", error);
    return `honsha: the kit's rules could not be written to ${file}, so sessions may lack some: ${quoted(error)}`;
  }
}

/**
 * Never stops the context: the download cache loses what no run can still use (lib/cache.ts), and on Windows the
 * folder it was in before, inside the host folder, goes; why it could not is the person's to read.
 */
function pruneCaches(): string | undefined {
  try {
    if (process.platform === "win32") rmSync(path.join(hostDir(), "cache"), { recursive: true, force: true });
    pruneCache(cacheDir(), Date.now());
    return undefined;
  } catch (error) {
    warn("context", error);
    return `honsha: the kit's download cache could not be pruned: ${quoted(error)}`;
  }
}

/** Never stops the context: a failure here costs at most a repeated or a missed delivery of rules. */
function rearm({ cwd, source, sessionId }: HookInput): void {
  try {
    if (source === "startup") pruneSessions(markersRoot(cwd));
    else if (sessionId !== undefined && (source === "compact" || source === "clear"))
      clearSession(markersRoot(cwd), sessionId);
  } catch (error) {
    warn("context", error);
  }
}

function openItem(cwd: string): WorkItem | undefined {
  try {
    return readWorkItem(cwd);
  } catch (error) {
    warn("context", error);
    return undefined;
  }
}
