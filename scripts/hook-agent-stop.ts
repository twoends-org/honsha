// The SubagentStop hook. When a reviewer or an assessor of the plugin's ends, it keeps the agent's answer for the
// command that records it, so that the session carries no verdict on its own change. An answer that is not in its form
// it gives back once, with code 2 and the reason on stderr, which the platform hands to the agent: the agent then
// answers again. Outside a project that has joined, and for every other agent, it does nothing.

import { readFileSync } from "node:fs";
import { assessKeep } from "./commands/assess.ts";
import { reviewKeep } from "./commands/review.ts";
import { KIND, KINDS } from "./lib/assessment.ts";
import { findProjectRoot } from "./lib/paths.ts";
import { isReviewer } from "./lib/review.ts";

interface HookInput {
  cwd?: unknown;
  agent_type?: unknown;
  last_assistant_message?: unknown;
  /** True where the agent is already answering again because of this hook. */
  stop_hook_active?: unknown;
}

/** What to tell the agent, or null where its answer is kept or is none of the plugin's. */
function complaint(): string | null {
  const input = JSON.parse(readFileSync(0, "utf8")) as HookInput;
  const { agent_type: type, last_assistant_message: answer } = input;
  if (typeof type !== "string" || !type.startsWith("honsha:") || typeof answer !== "string") return null;
  const folder = typeof input.cwd === "string" && input.cwd !== "" ? input.cwd : process.cwd();
  if (findProjectRoot(folder) === null) return null;

  const agent = type.slice("honsha:".length);
  const kind = KINDS.find((each) => KIND[each].agent === agent);
  let said: string | null = null;
  if (isReviewer(agent)) said = reviewKeep(folder, agent, answer);
  else if (kind !== undefined) said = assessKeep(folder, kind, answer);
  // An agent is sent back once: one that answers out of form twice ends, and the command says that no answer is kept.
  return input.stop_hook_active === true ? null : said;
}

try {
  const said = complaint();
  if (said !== null) {
    process.stderr.write(`honsha: ${said}\n`);
    process.exitCode = 2;
  }
} catch (error) {
  process.stderr.write(
    `honsha: the hook of an agent's end failed: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
}
