// What the tests of the hook of an agent's start share: how the hook is started, and what waits for a reviewer.

import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { workNew } from "../modules/flow/open.ts";
import { fillWork } from "../modules/flow/testing.ts";
import { review } from "../modules/review/rounds.ts";
import { PLUGIN_ROOT } from "./paths.ts";
import { spawnSync } from "./programs.ts";
import { commitFile, joinedProject, temporaryFolder } from "./testing.ts";

/** Starts the hook as the platform does before an agent starts: the tool's input on stdin, the verdict as the exit code. */
export function starts(agent: unknown, prompt: unknown): { status: number | null; errors: string } {
  const { status, errors } = startsIn(temporaryFolder(), agent, prompt);
  return { status, errors };
}

/** The same in a session that is in this folder, with what the hook answers the platform. */
export function startsIn(
  folder: string,
  agent: unknown,
  prompt: unknown,
  home = temporaryFolder(),
): { status: number | null; errors: string; answer: string } {
  const result = spawnSync(process.execPath, [join(PLUGIN_ROOT, "base", "hook-agent.ts")], {
    input: JSON.stringify({ cwd: folder, tool_name: "Agent", tool_input: { subagent_type: agent, prompt } }),
    encoding: "utf8",
    // The home of whoever runs the tests is not this test's: Node reads it from one of these, by the system.
    env: { ...process.env, HOME: home, USERPROFILE: home },
  });
  return { status: result.status, errors: result.stderr, answer: result.stdout };
}

/** A pack as a command leaves it, with forward slashes in its path. */
export function packFile(name: string): string {
  const folder = temporaryFolder();
  mkdirSync(join(folder, "round-1"));
  writeFileSync(join(folder, "round-1", name), "# Pack\n");
  return join(folder, "round-1", name).replaceAll("\\", "/");
}

export const NOW = new Date(2026, 11, 6, 9, 0);
export const PASSES = 'node -e "process.exit(0)"';

/** The line for an agent that a command prints among its lines, as the session gives it to the agent. */
export function lineIn(lines: string[], opens: string): string {
  const line = lines.map((each) => each.slice(each.indexOf(opens))).find((each) => each.startsWith(opens));
  assert.ok(line !== undefined, lines.join("\n"));
  return line;
}

/** A project where a round of the review waits for its reviewer, and the line that the round's command prints for it. */
export function withRound(profile: object = {}): { project: string; prompt: string } {
  const project = joinedProject({ verify: [PASSES], ...profile });
  workNew(project, { slug: "add-login", lane: "standard", now: NOW }, () => {});
  fillWork(project, "0001-add-login");
  commitFile(project, "src.txt", "one\n");
  const lines: string[] = [];
  review(project, (line) => lines.push(line));
  return { project, prompt: lineIn(lines, "Pack: ") };
}
