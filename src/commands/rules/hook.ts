// Plumbing shared by the hook commands: `context` (SessionStart), `rules` and `monitor` (PreToolUse).
//
// Claude Code sends one JSON object on standard input, read up to MAX_INPUT bytes. A field that is missing or of the
// wrong type reads as absent. An internal error, an input over the cap included, becomes one stderr line. `context`
// then exits 0: a session starts even when it fails. `rules` and `monitor` exit 70, which their `"onFailure": "block"`
// in hooks.json turns into a refusal of the call with that line as its reason (tested on Claude Code 2.1.335): a hook
// that cannot read or record what it needs to decide denies. So does one that cannot start or times out.
import { EXIT } from "../../lib/errors.ts";
import { isRecord, parseJson } from "../../lib/json.ts";
import { quoted } from "../../lib/quoted.ts";

// A refusal's reason, before the error that names what failed. Only the person can type /reload-plugins.
const REFUSED =
  "cannot decide, so the call is refused; fix what follows (a kit file: update the plugin, then /reload-plugins)";

/**
 * The most a hook reads from standard input, in bytes; more is an internal error, read no further. The largest input
 * is a tool's, which the model wrote in one answer: at most 128,000 tokens on today's models, a few bytes each, under
 * 8 MiB even JSON-escaped. A SessionStart input is a few hundred bytes.
 */
export const MAX_INPUT = 16 * 1024 * 1024;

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
type Decide = (input: HookInput) => object | undefined | Promise<object | undefined>;

/** Runs a hook: prints `decide`'s result as the hook's JSON output. An internal error exits with `failure`. */
export async function runHook(name: string, decide: Decide, failure: number = EXIT.ok): Promise<number> {
  try {
    // Run by hand in a terminal there is no hook input: waiting for one would hang.
    const output = await decide(parseInput(process.stdin.isTTY ? "" : await capped(process.stdin)));
    if (output) process.stdout.write(`${JSON.stringify(output)}\n`);
  } catch (error) {
    warn(`${name}: ${failure === EXIT.ok ? "skipped" : REFUSED}`, error);
    return failure;
  }
  return EXIT.ok;
}

/** A PreToolUse hook's output that stops the tool call; Claude Code shows `reason` to the session. */
export function deny(reason: string): object {
  const decision = { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason };
  return { hookSpecificOutput: decision };
}

/** One short stderr line: a refusal's reason; Claude Code shows any other hook's stderr only in its debug output. */
export function warn(what: string, error: unknown): void {
  process.stderr.write(`honsha ${what}: ${quoted(error)}\n`);
}

/** The stream's text, refused once it passes MAX_INPUT bytes. */
async function capped(stream: NodeJS.ReadableStream): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of stream) {
    const bytes = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
    size += bytes.length;
    if (size > MAX_INPUT) throw new Error(`the hook input is over ${MAX_INPUT} bytes`);
    chunks.push(bytes);
  }
  return Buffer.concat(chunks).toString("utf8");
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
