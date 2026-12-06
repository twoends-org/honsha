// The PreToolUse hook of the tool that starts an agent. It ends with code 2, and the reason on stderr, to refuse the
// start of a reviewer or an assessor of the plugin's with a prompt that is more than the path of its pack: the
// platform then gives the reason to the session. An agent of the plugin's that starts is given the model that the
// machine's file names for its level, where it names one. Every other agent goes on as it was asked, and so does an
// error of the hook's own, which ends it with code 1 and is shown without stopping the start.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { agentRefusal } from "./lib/gate.ts";
import { modelOf, MODELS_FILE, parseModels } from "./lib/models.ts";
import { givenMachineFolder } from "./lib/paths.ts";

interface HookInput {
  tool_input?: { subagent_type?: unknown; prompt?: unknown } | null;
}

/** The model of the machine's file for this agent, or null where the agent runs on the session's. */
function machineModel(agent: string): string | null {
  const folder = givenMachineFolder(process.argv[2]);
  const file = folder === null ? null : join(folder, MODELS_FILE);
  return file !== null && existsSync(file) ? modelOf(agent, parseModels(readFileSync(file, "utf8"))) : null;
}

try {
  const { tool_input: asked } = JSON.parse(readFileSync(0, "utf8")) as HookInput;
  const agent = typeof asked?.subagent_type === "string" ? asked.subagent_type : null;
  const reason =
    agent === null
      ? null
      : agentRefusal({ agent, prompt: typeof asked?.prompt === "string" ? asked.prompt : "", exists: existsSync });
  if (reason !== null) {
    process.stderr.write(`honsha: ${reason}\n`);
    process.exitCode = 2;
  } else if (agent !== null) {
    const model = machineModel(agent);
    // It decides no permission: the start is allowed or asked as it would be without the model.
    if (model !== null) {
      process.stdout.write(
        JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", updatedInput: { ...asked, model } } }),
      );
    }
  }
} catch (error) {
  process.stderr.write(
    `honsha: the agent hook failed, and the agent starts: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
}
