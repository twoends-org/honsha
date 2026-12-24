// The plugin's agents, which read a pack and nothing else: what a session may start each with, and which module each
// is of.

import { relative, resolve } from "node:path";
import type { Module } from "./module.ts";
import { allModules } from "./registry.ts";

const OURS = "honsha:";

/** The name of an agent of the plugin's, without the plugin's, as the platform names it, with its module; or null. */
export function ownAgent(named: string): { agent: string; module: Module } | null {
  if (!named.startsWith(OURS)) return null;
  const agent = named.slice(OURS.length);
  const module = allModules().find(({ agents }) => agents?.includes(agent));
  return module === undefined ? null : { agent, module };
}

/** The one line that a command prints for the session to give to an agent. */
const promptOf = (pack: string): string => `Pack: ${pack}`;

/** The lines by which a command has the session start these agents, each with the path of its pack. */
export function startLines(agents: { agent: string; pack: string }[]): string[] {
  const one = agents.length === 1;
  return [
    `Start ${one ? "this agent, with" : "these agents together, each with"} this prompt and nothing more:`,
    ...agents.map(({ agent, pack }) => `  ${OURS}${agent}   ${promptOf(pack)}`),
  ];
}

export interface AgentStart {
  /** The agent that the session is about to start, as the platform names it: `honsha:reviewer`. */
  agent: string;
  prompt: string;
  /** Whether a file is there. */
  exists(path: string): boolean;
  /**
   * In a project, the pack that waits for this agent there, as its command prints the path, or null where none
   * waits. Left out outside a project, where no command says which pack waits.
   */
  awaited?: string | null;
}

/**
 * Why the start of an agent of the plugin's is refused, or null where it may go on. It starts from a pack and from
 * nothing that the session adds: what the author says of the change is not its to read. In a project the pack is the
 * one that waits for the agent there, which a command built: a verdict on any other text would be kept as the round's,
 * or the assessment's.
 */
export function agentRefusal({ agent, prompt, exists, awaited }: AgentStart): string | null {
  const opens = promptOf("");
  const line = prompt.trim();
  const path = line.startsWith(opens) ? line.slice(opens.length).trim() : "";
  // A way round through another folder names the same file, and the folder's name can say anything to the agent.
  const round = path.split(/[\\/]/).includes("..");
  if (line.includes("\n") || round || !/[\\/][\w-]*pack\.md$/.test(path) || !exists(path)) {
    return (
      `${agent} starts from a pack and from nothing else: what you would add is not its to read. ` +
      `Give it the one line that the command which asks for it prints, \`${promptOf("<path>")}\`, and nothing more.`
    );
  }
  if (awaited === undefined) return null;
  if (awaited === null) {
    return `nothing waits for ${agent} in this project: the command that asks for it builds its pack first, and prints the line to give it.`;
  }
  // One place can be written in more ways than one: the two paths are compared as the system reads them.
  if (relative(resolve(awaited), resolve(path)) === "") return null;
  return (
    `${agent} starts from the pack that waits for it in this project, and this is another. ` +
    `Give it \`${promptOf(awaited)}\`, and nothing more.`
  );
}
