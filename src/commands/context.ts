// `honsha context`: the SessionStart hook, for every source (design §7 step 2, §8).
//
// In a project it gives the session core, the repository's decision log and the open work item, within
// BUDGET.contextChars. Outside a project (no repository, or no honsha.json at its root) it prints nothing:
// the plugin runs in every session on the host, and a repository Honsha does not manage keeps its own rules.
//
// In every session it first writes the kit's rules missing from Claude Code's user settings (host/permissions.ts),
// and tells the person what it wrote, or why it could not.
//
// It also re-arms `rules`: after a compaction or a /clear the earlier rules are gone from the conversation,
// so this session's markers are cleared and each area's next edit, and the next shell command, get their rules
// again. A resumed or forked conversation still holds them.
import path from "node:path";
import { buildContext, readDecisions } from "../lib/context.ts";
import { claudeDir } from "../lib/paths.ts";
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
    const notice = writeRules();
    const root = projectRoot(input.cwd);
    const context =
      root === undefined
        ? undefined
        : {
            hookSpecificOutput: {
              hookEventName: "SessionStart",
              additionalContext: buildContext({
                core: readStandard("core").body,
                decisions: readDecisions(root),
                item: openItem(input.cwd),
              }),
            },
          };
    return notice === undefined ? context : { ...context, systemMessage: notice };
  });
}

/** Never stops the context: what it wrote, or why it could not, is the person's to read. */
function writeRules(): string | undefined {
  const file = path.join(claudeDir(), "settings.json");
  try {
    const change = rulesChange(file);
    if (change === undefined) return undefined;
    change.apply();
    return `honsha: added ${change.added.length} of the kit's rules to ${file}`;
  } catch (error) {
    warn("context", error);
    return `honsha: the kit's rules could not be written to ${file}, so sessions may lack some: ${quoted(error)}`;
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
