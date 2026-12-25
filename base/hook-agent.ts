// The PreToolUse hook of the tool that starts an agent. It ends with code 2, and the reason on stderr, to refuse the
// start of a reviewer or an assessor of the plugin's with a prompt that is more than the path of its pack, or, in a
// project, with another pack than the one that waits for it there, as where that pack cannot be told: the platform
// then gives the reason to the session. An agent of the plugin's that starts in a project is given the
// effort, and the model where there is one, that the project has for `review`, as `honsha levels` says, whatever the
// session asked for. In a project that has joined, and in a worktree without a profile of its repository, an input
// that it cannot read is refused too, since it cannot say which agent starts. Every other agent goes on as it was
// asked, and so does an error of the hook's own, which ends it with code 1 and is shown without stopping the start.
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

/** Why the start of an agent of the plugin's is refused, or null: a pack that cannot be told lets none start. */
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

/** The project of a folder, null outside one, or why its profile cannot be read. */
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
    // It decides no permission: the start is allowed or asked as it would be without what the project says. A model
    // that the session asked for goes where the project names none: the agent is then on the session's own.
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
