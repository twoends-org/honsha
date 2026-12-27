// The PreToolUse hook of the tool that starts an agent: it refuses a reviewer or an assessor of the plugin's any prompt
// but the path of its pack, and starts it on the effort, and the model, that the project has for `review`. An error of
// its own ends it with code 1, and stops no start.
import { existsSync } from "node:fs";
import { agentRefusal, ownAgent } from "./agents.ts";
import { readInput, unreadRefusal } from "./hook.ts";
import { findProjectRoot, onAnotherHost } from "./paths.ts";
import { type Project, projectAt } from "./project.ts";
import { modulesOn, offHere } from "./registry.ts";

type OwnAgent = NonNullable<ReturnType<typeof ownAgent>>;

interface HookInput {
  cwd?: unknown;
  tool_input?: { subagent_type?: unknown; prompt?: unknown } | null;
}

/** A pack that cannot be told refuses the start, where any other error of the hook lets it go on. */
function ownRefusal(
  project: Project | null,
  named: string,
  { agent, module }: OwnAgent,
  prompt: string,
  folder: string,
): string | null {
  let awaited: string | null | undefined;
  if (project !== null) {
    const on = modulesOn(project.profile);
    if (!on.includes(module)) return offHere(module);
    try {
      awaited = null;
      for (const each of on) awaited ??= each.pack?.(project, agent) ?? null;
    } catch (error) {
      return `the pack that waits for ${named} in this project cannot be told, and the agent does not start: ${error instanceof Error ? error.message : String(error)}`;
    }
  }
  const exists = (path: string): boolean => !onAnotherHost(path, folder) && existsSync(path);
  return agentRefusal({ agent: named, prompt, exists, awaited });
}

function projectOf(folder: string): Project | null | { why: string } {
  if (findProjectRoot(folder) === null) return null;
  try {
    return projectAt(folder);
  } catch (error) {
    return { why: error instanceof Error ? error.message : String(error) };
  }
}

try {
  const input = readInput();
  const { cwd, tool_input: asked } = (input ?? {}) as HookInput;
  const named = typeof asked?.subagent_type === "string" ? asked.subagent_type : null;
  const own = named === null ? null : ownAgent(named);
  const folder = typeof cwd === "string" && cwd !== "" ? cwd : process.cwd();
  const project = own === null ? null : projectOf(folder);
  let reason: string | null = null;
  if (input === null) reason = unreadRefusal("say which agent starts or with what prompt");
  else if (project !== null && "why" in project)
    reason = `the pack that waits for ${named} in this project cannot be told, and the agent does not start: ${project.why}`;
  else if (named !== null && own !== null)
    reason = ownRefusal(project, named, own, typeof asked?.prompt === "string" ? asked.prompt : "", folder);
  if (reason !== null) {
    process.stderr.write(`honsha: ${reason}\n`);
    process.exitCode = 2;
  } else if (project !== null && !("why" in project)) {
    // No permission is decided here: the start is allowed or asked as it would be without the hook. A model that the
    // session asked for goes even where the project names none: the agent then runs on the session's own.
    const { model: _, ...kept } = asked as Record<string, unknown>;
    const updatedInput = { ...kept, ...project.profile.activities.review };
    process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", updatedInput } }));
  }
} catch (error) {
  process.stderr.write(
    `honsha: the agent hook failed, and the agent starts: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
}
