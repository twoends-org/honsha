// The plugin's agents: the module of each, and the one prompt that a session may start it with.

import { relative, resolve } from "node:path";
import type { Module } from "./module.ts";
import type { Profile } from "./profile.ts";
import { allModules } from "./registry.ts";

const OURS = "honsha:";

export function ownAgent(named: string): { agent: string; module: Module } | null {
  if (!named.startsWith(OURS)) return null;
  const agent = named.slice(OURS.length);
  const module = allModules().find(({ agents }) => agents?.includes(agent));
  return module === undefined ? null : { agent, module };
}

const promptOf = (pack: string): string => `Pack: ${pack}`;

/**
 * The hook gives an agent the effort and the model of `review`, whatever the session asks. They are said all the same:
 * the platform's auto mode may refuse a start that a hook changed after it was judged.
 */
export function startLines({ activities }: Profile, agents: { agent: string; pack: string }[]): string[] {
  const { effort, model } = activities.review;
  const at = `at the effort \`${effort}\`${model === undefined ? "" : ` on the model \`${model}\``}`;
  return [
    agents.length === 1
      ? `Start this agent ${at}, with this prompt and nothing more:`
      : `Start these agents together ${at}, each with this prompt and nothing more:`,
    ...agents.map(({ agent, pack }) => `  ${OURS}${agent}   ${promptOf(pack)}`),
  ];
}

export interface AgentStart {
  /** As the platform names it: `honsha:reviewer`. */
  agent: string;
  prompt: string;
  exists(path: string): boolean;
  /** The path of the pack that waits for this agent: null where none waits, left out outside a project. */
  awaited?: string | null;
}

/**
 * What the author says of the change is not the agent's to read, so its prompt is the path of a pack and nothing more.
 * In a project that is the pack that waits for it: a verdict on any other text would be kept as the round's, or the
 * assessment's.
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
