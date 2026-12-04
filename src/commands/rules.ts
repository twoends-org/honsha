// `honsha rules`: the PreToolUse hook on file edits and shell commands (design §8, first delivery).
//
// The first time a session edits a file of an area or stack, the edit is denied once and the reason carries
// those rules. The first shell command (Bash or PowerShell) of a session working in a project gets the host
// file of this platform the same way. The retry passes. Each standards file reaches a session (and each
// subagent) once, until `context` re-arms the session after a compaction or a /clear.
//
// What passes without a word: a file, or a session's folder, in no project; an area, stack or platform without
// a standards file yet; calls in parallel with the one that delivered the rules. Internal errors pass too, with
// a stderr note: the review is the second delivery.
import { existsSync } from "node:fs";
import path from "node:path";
import { classify, loadAreaMap } from "../lib/areas.ts";
import { loadProjectConfig } from "../lib/project.ts";
import { hostPlatform, readStandard, standardPath } from "../lib/standards.ts";
import { runHook, type HookInput } from "./rules/hook.ts";
import { locate, projectRoot } from "./rules/locate.ts";
import { claim, markersRoot } from "./rules/markers.ts";

export const summary =
  "PreToolUse hook: stops a session's first edit in an area or stack, and its first shell command, " +
  "once with their rules.";

const SHELLS = new Set(["Bash", "PowerShell"]);

type Kind = "area" | "stack" | "host";

interface Rule {
  kind: Kind;
  name: string;
  /** The standards file's body (before `## Sources`). */
  body: string;
}

/** The tool call the hook was asked about, and the rules that apply to it. */
interface Call {
  what: string;
  rules: Rule[];
}

export function run(): Promise<number> {
  return runHook("rules", decide);
}

function decide(input: HookInput): object | undefined {
  const call = SHELLS.has(input.toolName ?? "") ? shellCall(input.cwd) : editCall(input);
  if (call === undefined || call.rules.length === 0) return undefined;
  const { sessionId, agentId } = input;
  if (sessionId === undefined) throw new Error("no session_id in the hook input");
  const root = markersRoot(input.cwd);
  // The marker's file name: area, stack and host names are already safe file names (src/lib/standards.ts).
  const fresh = call.rules.filter((rule) => claim(root, sessionId, agentId, `${rule.kind}-${rule.name}`));
  if (fresh.length === 0) return undefined;
  const intro =
    `Honsha stopped this ${call.what} once, so that you read the rules below first. ` +
    "Check it against them, then retry it: the retry passes. They hold for the rest of this session.";
  const sections = fresh.map(
    (rule) => `--- ${rule.kind} ${rule.name} (standards/${rule.kind}s/${rule.name}.md)\n\n${rule.body}`,
  );
  return {
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason: [intro, ...sections].join("\n\n"),
    },
  };
}

/** An edit gets the areas and stacks of the file, in the file's own project: areas first. */
function editCall(input: HookInput): Call | undefined {
  if (input.filePath === undefined) return undefined;
  const located = locate(path.resolve(input.cwd, input.filePath));
  const project = located === undefined ? undefined : loadProjectConfig(located.root);
  if (located === undefined || project === undefined) return undefined;
  const { areas, stacks } = classify([located.file], loadAreaMap(), project);
  return {
    what: `edit of ${located.file}`,
    rules: [...standards("area", areas.keys()), ...standards("stack", stacks.keys())],
  };
}

/** A shell command gets the host file of this platform, when the session works in a project. */
function shellCall(cwd: string): Call | undefined {
  const host = hostPlatform();
  const rules = host === undefined ? [] : standards("host", [host]);
  return rules.length > 0 && projectRoot(cwd) !== undefined ? { what: "shell command", rules } : undefined;
}

function standards(kind: Kind, names: Iterable<string>): Rule[] {
  return [...names]
    .filter((name) => existsSync(standardPath(kind, name)))
    .map((name) => ({ kind, name, body: readStandard(kind, name).body }));
}
