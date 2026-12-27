// The hook that keeps the answer of a reviewer or an assessor of the plugin's for the command that records it, so that
// the session carries no verdict on its own change. It runs as the agent ends (SubagentStop), where the answer is its
// last message, and before the hand-back tool (PreToolUse on SubagentHandback), where the answer is the tool's message
// and the agent's end then holds none.
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ownAgent } from "./agents.ts";
import { endHook, readInput } from "./hook.ts";
import { isObject } from "./json.ts";
import { findProjectRoot } from "./paths.ts";
import { projectAt, stateFolder } from "./project.ts";
import { modulesOn } from "./registry.ts";

interface HookInput {
  cwd?: unknown;
  agent_id?: unknown;
  agent_type?: unknown;
  /** Missing at the end of an agent that handed its report back. */
  last_assistant_message?: unknown;
  /** At an agent's end: true where the agent is already answering again because of this hook. */
  stop_hook_active?: unknown;
  tool_input?: unknown;
}

/** Undefined where the input is no hand-back's. */
function handedBack(input: unknown): unknown {
  return isObject(input) ? input["message"] : undefined;
}

/** Notes the agent where it was not sent back yet: the platform says it at an agent's end, and not at a hand-back. */
function sentBack(root: string, agent: string): boolean {
  const file = join(stateFolder(root), "sent-back");
  if (existsSync(file) && readFileSync(file, "utf8").split("\n").includes(agent)) return true;
  appendFileSync(file, `${agent}\n`);
  return false;
}

/**
 * What to tell the agent, or null, as always outside a project that has joined. It throws where the input or a record
 * cannot be read, which ends the hook with code 1: code 2 would hold the agent back, or refuse its hand-back, at every
 * try.
 */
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
  if (typeof type !== "string" || typeof answer !== "string") return null;
  const folder = typeof input.cwd === "string" && input.cwd !== "" ? input.cwd : process.cwd();
  const root = findProjectRoot(folder);
  if (root === null) return null;

  const own = ownAgent(type);
  if (own === null) return null;
  const project = projectAt(folder);
  let said: string | null = null;
  for (const module of modulesOn(project.profile)) said ??= module.answer?.(project, own.agent, answer) ?? null;
  if (said === null) return null;
  // An agent is sent back once: out of form a second time it ends, and the command says that no answer is kept. At a
  // hand-back one that the platform does not name cannot be told from the next, and is not sent back.
  const { agent_id: id } = input;
  const again = handed === undefined ? input.stop_hook_active === true : typeof id !== "string" || sentBack(root, id);
  return again ? null : said;
}

endHook("the hook of an agent's answer failed", complaint);
