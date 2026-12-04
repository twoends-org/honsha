// `honsha context`: the SessionStart hook, for every source (design §7 step 2, §8).
//
// In a project it gives the session core, the repository's decision log and the open work item, within
// BUDGET.contextChars. Outside a project (no repository, or no honsha.json at its root) it prints nothing:
// the plugin runs in every session on the host, and a repository Honsha does not manage keeps its own rules.
//
// It also re-arms `rules`: after a compaction or a /clear the earlier rules are gone from the conversation,
// so this session's markers are cleared and each area's next edit, and the next shell command, get their rules
// again. A resumed or forked conversation still holds them.
import { buildContext, readDecisions } from "../lib/context.ts";
import { readStandard } from "../lib/standards.ts";
import { readWorkItem, type WorkItem } from "../lib/state.ts";
import { runHook, warn, type HookInput } from "./rules/hook.ts";
import { projectRoot } from "./rules/locate.ts";
import { clearSession, markersRoot, pruneSessions } from "./rules/markers.ts";

export const summary = "SessionStart hook: gives the session core, the repository's decisions and the open work item.";

export function run(): Promise<number> {
  return runHook("context", (input) => {
    rearm(input);
    const root = projectRoot(input.cwd);
    if (root === undefined) return undefined;
    const text = buildContext({
      core: readStandard("core").body,
      decisions: readDecisions(root),
      item: openItem(input.cwd),
    });
    return { hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: text } };
  });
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
