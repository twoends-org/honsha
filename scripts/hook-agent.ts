// The PreToolUse hook of the tool that starts an agent. It ends with code 2, and the reason on stderr, to refuse the
// start of a reviewer or an assessor of the plugin's with a prompt that is more than the path of its pack: the
// platform then gives the reason to the session. Every other agent goes on, and so does an error of its own, which
// ends it with code 1 and is shown without stopping the start.

import { existsSync, readFileSync } from "node:fs";
import { agentRefusal } from "./lib/gate.ts";

interface HookInput {
  tool_input?: { subagent_type?: unknown; prompt?: unknown } | null;
}

try {
  const { tool_input: asked } = JSON.parse(readFileSync(0, "utf8")) as HookInput;
  const reason =
    typeof asked?.subagent_type === "string"
      ? agentRefusal({
          agent: asked.subagent_type,
          prompt: typeof asked.prompt === "string" ? asked.prompt : "",
          exists: existsSync,
        })
      : null;
  if (reason !== null) {
    process.stderr.write(`honsha: ${reason}\n`);
    process.exitCode = 2;
  }
} catch (error) {
  process.stderr.write(
    `honsha: the agent hook failed, and the agent starts: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
}
