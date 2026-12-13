// The hook of an agent's answer. When a reviewer or an assessor of the plugin's gives its answer, it keeps it for the
// command that records it, so that the session carries no verdict on its own change. The platform has two ways to
// take an agent's answer, and this hook stands on both: as the agent ends (SubagentStop), where the answer is the
// agent's last message, and before the agent delivers its report through the hand-back tool (PreToolUse on
// SubagentHandback), where the answer is the tool's message and the agent's end then holds none. An answer that is
// not in its form it gives back once, with code 2 and the reason on stderr, which the platform hands to the agent: the
// agent then answers again. In a project that has joined, an input that it cannot read ends it with code 1, and so
// does a record of the round or of the assessment that cannot be read: it keeps nothing, and the command that records
// the answers says that none is kept. Code 2 would hold the agent back, or refuse its hand-back, at every try. Outside
// a project that has joined, and for every other agent, it does nothing.

import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { assessKeep } from "./commands/assess.ts";
import { reviewKeep } from "./commands/review.ts";
import { KIND, KINDS } from "./lib/assessment.ts";
import { endHook, readInput } from "./lib/hook.ts";
import { findProjectRoot } from "./lib/paths.ts";
import { stateFolder } from "./lib/project.ts";
import { isReviewer } from "./lib/review.ts";

interface HookInput {
  cwd?: unknown;
  agent_id?: unknown;
  agent_type?: unknown;
  /** At an agent's end: what it said last. It is missing where the agent handed its report back. */
  last_assistant_message?: unknown;
  /** At an agent's end: true where the agent is already answering again because of this hook. */
  stop_hook_active?: unknown;
  /** Before a tool of the agent's runs: the hand-back's holds the report as `message`. */
  tool_input?: unknown;
}

/** The report that a hand-back delivers, or undefined where the input is no hand-back's. */
function handedBack(input: unknown): unknown {
  return typeof input === "object" && input !== null && "message" in input ? input.message : undefined;
}

/**
 * Whether this agent was sent back from a hand-back already, which is noted here where it was not. The platform says
 * it at an agent's end and not at a hand-back, so git's folder keeps the agents that were sent back.
 */
function sentBack(root: string, agent: string): boolean {
  const file = join(stateFolder(root), "sent-back");
  if (existsSync(file) && readFileSync(file, "utf8").split("\n").includes(agent)) return true;
  appendFileSync(file, `${agent}\n`);
  return false;
}

/** What to tell the agent, or null where its answer is kept or is none of the plugin's. */
function complaint(): string | null {
  const read = readInput();
  if (read === null) {
    if (findProjectRoot(process.cwd()) === null) return null;
    throw new Error("the platform gave it an input that is no JSON object, so no answer is kept");
  }
  const input = read as HookInput;
  const { agent_type: type } = input;
  const handed = handedBack(input.tool_input);
  const answer = handed === undefined ? input.last_assistant_message : handed;
  if (typeof type !== "string" || !type.startsWith("honsha:") || typeof answer !== "string") return null;
  const folder = typeof input.cwd === "string" && input.cwd !== "" ? input.cwd : process.cwd();
  const root = findProjectRoot(folder);
  if (root === null) return null;

  const agent = type.slice("honsha:".length);
  const kind = KINDS.find((each) => KIND[each].agent === agent);
  let said: string | null = null;
  if (isReviewer(agent)) said = reviewKeep(folder, agent, answer);
  else if (kind !== undefined) said = assessKeep(folder, kind, answer);
  if (said === null) return null;
  // An agent is sent back once: one that answers out of form twice ends, and the command says that no answer is kept.
  // At a hand-back an agent that the platform does not name cannot be told from the next one, and is not sent back.
  const { agent_id: id } = input;
  const again = handed === undefined ? input.stop_hook_active === true : typeof id !== "string" || sentBack(root, id);
  return again ? null : said;
}

endHook("the hook of an agent's answer failed", complaint);
