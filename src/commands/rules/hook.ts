// Plumbing shared by the two hook commands, `context` (SessionStart) and `rules` (PreToolUse).
//
// Claude Code sends one JSON object on standard input. A field that is missing or of the wrong type reads as
// absent, and any internal error becomes one stderr line and exit 0: a hook must never break a session.
import { text } from "node:stream/consumers";
import { errorMessage, EXIT } from "../../lib/errors.ts";
import { isRecord } from "../../lib/json.ts";

export interface HookInput {
  sessionId: string | undefined;
  /** Present when the hook fires inside a subagent, which has a context of its own. */
  agentId: string | undefined;
  cwd: string;
  /** SessionStart: startup, resume, clear, compact or fork. */
  source: string | undefined;
  /** PreToolUse: the tool, such as Edit or Bash. */
  toolName: string | undefined;
  /** PreToolUse: the file the tool writes (`file_path`, or `notebook_path` for NotebookEdit). */
  filePath: string | undefined;
}

/** Runs a hook: prints `body`'s result as the hook's JSON output, or nothing when it returns undefined. */
export async function runHook(name: string, body: (input: HookInput) => object | undefined): Promise<number> {
  try {
    // Run by hand in a terminal there is no hook input: waiting for one would hang.
    const output = body(parseInput(process.stdin.isTTY ? "" : await text(process.stdin)));
    if (output) process.stdout.write(`${JSON.stringify(output)}\n`);
  } catch (error) {
    warn(`${name}: skipped`, error);
  }
  return EXIT.ok;
}

/** One short stderr line: Claude Code shows a hook's stderr only in its debug output. */
export function warn(what: string, error: unknown): void {
  process.stderr.write(`honsha ${what}: ${(errorMessage(error).split("\n")[0] ?? "").slice(0, 200)}\n`);
}

function parseInput(json: string): HookInput {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    value = undefined;
  }
  const input = isRecord(value) ? value : {};
  const tool = isRecord(input["tool_input"]) ? input["tool_input"] : {};
  return {
    sessionId: stringField(input["session_id"]),
    agentId: stringField(input["agent_id"]),
    cwd: stringField(input["cwd"]) ?? process.cwd(),
    source: stringField(input["source"]),
    toolName: stringField(input["tool_name"]),
    filePath: stringField(tool["file_path"]) ?? stringField(tool["notebook_path"]),
  };
}

function stringField(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined;
}
