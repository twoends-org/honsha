// Plumbing shared by the hook commands: `context` (SessionStart), `rules` and `monitor` (PreToolUse).
//
// Claude Code sends one JSON object on standard input. A field that is missing or of the wrong type reads as
// absent. An internal error becomes one stderr line and, for `context` and `rules`, exit 0: those hooks must never
// break a session. `monitor` exits 70 instead, which its `"onFailure": "block"` in hooks.json turns into a refusal.
import { text } from "node:stream/consumers";
import { EXIT } from "../../lib/errors.ts";
import { isRecord, parseJson } from "../../lib/json.ts";
import { quoted } from "../../lib/quoted.ts";

export interface HookInput {
  sessionId: string | undefined;
  /** Present when the hook fires inside a subagent, which has a context of its own. */
  agentId: string | undefined;
  cwd: string;
  /** SessionStart: startup, resume, clear, compact or fork. */
  source: string | undefined;
  /** PreToolUse: the tool, such as Edit or Bash. */
  toolName: string | undefined;
  /** PreToolUse: the tool's parameters, when they are an object. */
  toolInput: Record<string, unknown> | undefined;
  /** PreToolUse: the file the tool writes (`file_path`, or `notebook_path` for NotebookEdit). */
  filePath: string | undefined;
}

/** A hook's decision on its input: its JSON output, or undefined for none. */
type Decide = (input: HookInput) => object | undefined;

/** Runs a hook: prints `decide`'s result as the hook's JSON output. An internal error exits with `failure`. */
export async function runHook(name: string, decide: Decide, failure: number = EXIT.ok): Promise<number> {
  try {
    // Run by hand in a terminal there is no hook input: waiting for one would hang.
    const output = decide(parseInput(process.stdin.isTTY ? "" : await text(process.stdin)));
    if (output) process.stdout.write(`${JSON.stringify(output)}\n`);
  } catch (error) {
    warn(`${name}: ${failure === EXIT.ok ? "skipped" : "failed"}`, error);
    return failure;
  }
  return EXIT.ok;
}

/** A PreToolUse hook's output that stops the tool call; Claude Code shows `reason` to the session. */
export function deny(reason: string): object {
  const decision = { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason };
  return { hookSpecificOutput: decision };
}

/** One short stderr line: Claude Code shows a hook's stderr only in its debug output. */
export function warn(what: string, error: unknown): void {
  process.stderr.write(`honsha ${what}: ${quoted(error)}\n`);
}

function parseInput(json: string): HookInput {
  const value = parseJson(json);
  const input = isRecord(value) ? value : {};
  const toolInput = isRecord(input["tool_input"]) ? input["tool_input"] : undefined;
  return {
    sessionId: stringField(input["session_id"]),
    agentId: stringField(input["agent_id"]),
    cwd: stringField(input["cwd"]) ?? process.cwd(),
    source: stringField(input["source"]),
    toolName: stringField(input["tool_name"]),
    toolInput,
    filePath: stringField(toolInput?.["file_path"]) ?? stringField(toolInput?.["notebook_path"]),
  };
}

function stringField(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined;
}
