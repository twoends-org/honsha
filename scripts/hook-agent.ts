// The PreToolUse hook of the tool that starts an agent. It ends with code 2, and the reason on stderr, to refuse the
// start of a reviewer or an assessor of the plugin's with a prompt that is more than the path of its pack: the
// platform then gives the reason to the session. An agent of the plugin's that starts is given the model and the
// effort that `honsha levels` wrote for its level on this machine, where it wrote any. In a project that has joined,
// and in a worktree without a profile of its repository, an input that it cannot read is refused too, since it cannot
// say which agent starts. Every other agent goes on as
// it was asked, and so does an error of the hook's own, which ends it with code 1 and is shown without stopping the
// start.

import { existsSync } from "node:fs";
import { agentRefusal } from "./lib/gate.ts";
import { readInput, unreadRefusal } from "./lib/hook.ts";
import { readLevels, settingOf } from "./lib/levels.ts";
import { homeFolder } from "./lib/paths.ts";

interface HookInput {
  tool_input?: { subagent_type?: unknown; prompt?: unknown } | null;
}

try {
  const input = readInput();
  const { tool_input: asked } = (input ?? {}) as HookInput;
  const agent = typeof asked?.subagent_type === "string" ? asked.subagent_type : null;
  let reason: string | null = null;
  if (input === null) reason = unreadRefusal("say which agent starts or with what prompt");
  else if (agent !== null)
    reason = agentRefusal({ agent, prompt: typeof asked?.prompt === "string" ? asked.prompt : "", exists: existsSync });
  if (reason !== null) {
    process.stderr.write(`honsha: ${reason}\n`);
    process.exitCode = 2;
  } else if (agent !== null) {
    const setting = settingOf(agent, readLevels(homeFolder()));
    // It decides no permission: the start is allowed or asked as it would be without what the level says.
    if (Object.keys(setting).length > 0) {
      process.stdout.write(
        JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", updatedInput: { ...asked, ...setting } } }),
      );
    }
  }
} catch (error) {
  process.stderr.write(
    `honsha: the agent hook failed, and the agent starts: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
}
