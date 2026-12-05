// Running a reviewer: a headless `claude -p` session as the agent in agents/<name>.md, answering against the
// verdict schema (design §9).
//
// The agent is always passed inline (`--agents` with `--agent`), read from the agents/ folder of the kit that
// runs this command. So the reviewer's prompt matches this kit's pack and schema, in development (plugin not
// installed) and once installed (where the same file is also the plugin's `honsha:<name>`).
import { readFileSync } from "node:fs";
import { CliError } from "../../lib/errors.ts";
import { programMessage, run, type RunResult } from "../../lib/exec.ts";
import { visibleLine } from "../../lib/invisible.ts";
import { hasFields, isRecord, parseJson } from "../../lib/json.ts";
import { claudeDir, kitPath } from "../../lib/paths.ts";
import { quoted } from "../../lib/quoted.ts";
import { denyRules } from "../host/permissions.ts";

export type AgentName = "reviewer" | "security-reviewer";

/** Runs `claude` with these arguments, the pack on standard input. Injected in tests. */
export type ClaudeRunner = (args: string[], input: string, cwd: string) => Promise<RunResult>;

/** An agent file: its name, and the definition that `claude --agents` takes. */
export interface Agent {
  name: string;
  definition: { description: string; prompt: string; tools: string[]; model?: string; effort?: string };
}

/** `decision`: a point only the person can settle (design §9). It goes to them and does not hold the rounds. */
const KINDS = ["bug", "hole", "core", "decision"] as const;

export interface Finding {
  kind: (typeof KINDS)[number];
  file: string;
  line: number;
  summary: string;
  recommendation: string;
}

/** The reviewer's answer. What it means for the rounds is decided by the script from it (review.ts). */
export interface Verdict {
  findings: Finding[];
  /**
   * One answer for each numbered entry of the pack, by its number (from 1): a blast-radius entry still holds, or a
   * point of the round before is settled: fixed, or the author's answer to it holds.
   */
  entries: { entry: number; holds: boolean; why: string }[];
}

// A schema took 2 turns for a trivial answer; reading the dependents takes many more.
const MAX_TURNS = 60;

export const runClaude: ClaudeRunner = (args, input, cwd) =>
  run("claude", args, { cwd, input, timeoutMs: 30 * 60_000 });

/** The verdict schema; `entries` is the number of the pack's numbered entries, each of which needs one answer. */
export function verdictSchema(entries: number): Record<string, unknown> {
  const text = { type: "string", minLength: 1 };
  const object = (properties: Record<string, unknown>) => ({
    type: "object",
    additionalProperties: false,
    required: Object.keys(properties),
    properties,
  });
  const finding = object({
    kind: { enum: KINDS },
    file: { type: "string" },
    line: { type: "integer", minimum: 0 },
    summary: text,
    recommendation: text,
  });
  const answer = object({
    entry: { type: "integer", minimum: 1, maximum: Math.max(1, entries) },
    holds: { type: "boolean" },
    why: text,
  });
  return object({
    findings: { type: "array", items: finding },
    entries: { type: "array", minItems: entries, maxItems: entries, items: answer },
  });
}

export function readAgent(name: AgentName): Agent {
  const file = kitPath("agents", `${name}.md`);
  return parseAgent(readFileSync(file, "utf8"), file);
}

/** Reads an agent file: a frontmatter of `key: value` lines, then the prompt. */
export function parseAgent(text: string, source: string): Agent {
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text.replace(/\r\n/g, "\n"));
  const field = (key: string) => new RegExp(`^${key}:[ \\t]*(.*\\S)`, "m").exec(match?.[1] ?? "")?.[1];
  const [name, description, tools, model, effort] = ["name", "description", "tools", "model", "effort"].map(field);
  if (match === null || name === undefined || description === undefined || tools === undefined) {
    throw new CliError(`${source}: needs a frontmatter with name, description and tools`);
  }
  const optional = { ...(model === undefined ? {} : { model }), ...(effort === undefined ? {} : { effort }) };
  return {
    name,
    definition: { description, prompt: (match[2] ?? "").trim(), tools: tools.split(/\s*,\s*/), ...optional },
  };
}

export function claudeArgs(agent: Agent, schema: Record<string, unknown>): string[] {
  // With --agent, only the agent's tools exist: without StructuredOutput, --json-schema silently yields prose.
  const tools = [...agent.definition.tools, "StructuredOutput"];
  // Each option with its value, as scripts/probe/flow.ts writes gh's.
  return [
    "-p",
    "--output-format",
    "json",
    "--json-schema",
    JSON.stringify(schema),
    "--agents",
    JSON.stringify({ [agent.name]: { ...agent.definition, tools } }),
    "--agent",
    agent.name,
    // A review is a one-off: it must not show up as a resumable session or start MCP servers.
    "--no-session-persistence",
    "--strict-mcp-config",
    // No user, project or local settings: the reviewed branch's CLAUDE.md, `.claude/` settings and hooks, and the
    // plugins the user enabled (Honsha's own context among them) never reach the reviewer. The user's language
    // setting goes with them, so the answer is in English like the rest of the kit. The account's email still comes,
    // as to every session, and no setting removes it: names.txt holds it (design §9).
    "--setting-sources",
    "",
    // Flag settings still load. The user's auto memory of the folder does too unless turned off here, and it can hold
    // personal notes that a finding would publish. The user's deny rules went with their settings: `host setup`'s
    // come back here, since the reviewer reads untrusted text and its Read tool reaches outside the worktree.
    "--settings",
    JSON.stringify({ autoMemoryEnabled: false, permissions: { deny: denyRules(claudeDir()) } }),
    "--max-turns",
    String(MAX_TURNS),
  ];
}

/** Asks one reviewer about the pack, whose `entries` are its numbered entries. */
export async function askReviewer(
  name: AgentName,
  pack: { text: string; entries: readonly string[] },
  cwd: string,
  runner: ClaudeRunner,
): Promise<Verdict> {
  const entries = pack.entries.length;
  const result = await runner(claudeArgs(readAgent(name), verdictSchema(entries)), pack.text, cwd);
  return parseVerdict(structuredOutput(result, name), entries, name);
}

/** The `structured_output` of `claude -p --output-format json`, or an error saying why there is none. */
export function structuredOutput(result: RunResult, who: string): unknown {
  if (result.timedOut) throw new CliError(`${who} timed out`);
  const value = parseJson(result.stdout);
  if (value === undefined) throw new CliError(`${who} failed (exit ${result.code}): ${quoted(programMessage(result))}`);
  if (!isRecord(value) || value["is_error"] === true || value["structured_output"] === undefined) {
    // Only text is quoted: an object in these fields would print as [object Object].
    const detail = isRecord(value)
      ? [value["result"], value["subtype"]].find((field) => typeof field === "string")
      : undefined;
    throw new CliError(
      `${who} gave no verdict (exit ${result.code})${detail === undefined ? "" : `: ${quoted(detail)}`}`,
    );
  }
  return value["structured_output"];
}

/**
 * Claude Code validates the answer against the schema. The script checks again what decides the outcome, and
 * what a schema cannot say: one answer for each numbered entry, and none for an entry the pack does not number.
 * Before any of that, every text in it becomes a visible line: a reviewer that read hidden instructions or escapes in
 * a file could pass them on to the session, the stamp and the PR, or start a line of its own in them.
 */
export function parseVerdict(output: unknown, entries: number, who: string): Verdict {
  const value = visible(output);
  if (!isVerdict(value)) throw new CliError(`${who} gave a malformed verdict: ${quoted(JSON.stringify(value))}`);
  if (value.entries.some(({ entry }) => entry < 1 || entry > entries))
    throw new CliError(`${who} answered an entry outside 1 to ${entries}`);
  const answered = new Set(value.entries.map((answer) => answer.entry));
  const missing = Array.from({ length: entries }, (_, i) => i + 1).find((entry) => !answered.has(entry));
  if (missing !== undefined) throw new CliError(`${who} gave no answer for entry ${missing}`);
  return value;
}

/**
 * `value` with each string in it, at any depth, as a visible line (lib/invisible.ts): one line, without ANSI escapes,
 * control or invisible characters, saying how many it lost, never silently. Object.fromEntries defines own
 * properties: a `__proto__` key stays a plain key.
 */
function visible(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(visible);
  if (isRecord(value)) return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, visible(item)]));
  return typeof value === "string" ? visibleLine(value) : value;
}

function isVerdict(value: unknown): value is Verdict {
  return (
    isRecord(value) &&
    Array.isArray(value["findings"]) &&
    value["findings"].every(isFinding) &&
    Array.isArray(value["entries"]) &&
    value["entries"].every(isAnswer)
  );
}

function isFinding(value: unknown): value is Finding {
  const fields = { file: "string", summary: "string", recommendation: "string" } as const;
  return hasFields(value, fields) && KINDS.some((kind) => kind === value["kind"]) && Number.isInteger(value["line"]);
}

function isAnswer(value: unknown): value is Verdict["entries"][number] {
  return hasFields(value, { holds: "boolean", why: "string" }) && Number.isInteger(value["entry"]);
}
