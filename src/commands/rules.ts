// `honsha rules`: the PreToolUse hook on file edits and shell commands (design §8, first delivery).
//
// The first time a session edits a file of an area or stack, the edit is denied once and the reason carries
// those rules. The first shell command (Bash or PowerShell) of a session working in a project gets the host
// file of this platform the same way. The retry passes. Each standards file reaches a session (and each
// subagent) once, until `context` re-arms the session after a compaction or a /clear. Then, in a project, a Bash
// command that posts to an issue or a PR of a public repository is scanned for personal names (rules/posts.ts).
//
// What passes without a word: a file, or a session's folder, in no project; a project's own area without a standards
// file yet; a platform the kit's map names no host for; a call whose rules the session already received, which reads
// none of them; calls in parallel with the one that delivered the rules. When the hook cannot read or record what it
// needs to decide (its input, the project's honsha.json, the kit's map, a file the kit has for an area, stack or host
// of that map, the markers), it fails, and hooks.json refuses the call with the reason (rules/hook.ts).
import { existsSync } from "node:fs";
import path from "node:path";
import { classify, loadAreaMap } from "../lib/areas.ts";
import { errorMessage, EXIT } from "../lib/errors.ts";
import { runGh } from "../lib/gh.ts";
import { hostDir } from "../lib/paths.ts";
import { loadProjectConfig, PROJECT_FILE, type ProjectConfig } from "../lib/project.ts";
import { readStandard, standardPath, type StandardKind } from "../lib/standards.ts";
import { deny, runHook, type HookInput } from "./rules/hook.ts";
import { locate, projectRoot } from "./rules/locate.ts";
import { claim, markersRoot, sessionDir } from "./rules/markers.ts";
import { checkPost } from "./rules/posts.ts";

export const summary =
  "PreToolUse hook: stops a session's first edit in an area or stack, and its first shell command, " +
  "once with their rules; scans a post to a public repository for personal names.";

const SHELLS = new Set(["Bash", "PowerShell"]);

/** The tool call the hook was asked about, and the standards files that apply to it. */
interface Call {
  what: string;
  rules: { kind: StandardKind; name: string }[];
}

export function run(): Promise<number> {
  return runHook("rules", decide, EXIT.internal);
}

async function decide(input: HookInput): Promise<object | undefined> {
  const delivered = deliver(input);
  if (delivered !== undefined || input.toolName !== "Bash") return delivered;
  const command = input.toolInput?.["command"];
  const root = projectRoot(input.cwd);
  return typeof command === "string" && root !== undefined
    ? await checkPost(command, { cwd: input.cwd, root }, { gh: runGh, namesDir: hostDir() })
    : undefined;
}

/** The rules a call gets once, as a refusal that carries them; undefined when it gets none. */
function deliver(input: HookInput): object | undefined {
  const call = SHELLS.has(input.toolName ?? "") ? shellCall(input.cwd) : editCall(input);
  if (call === undefined || call.rules.length === 0) return undefined;
  const { sessionId, agentId } = input;
  if (sessionId === undefined) throw new Error("no session_id in the hook input");
  const dir = sessionDir(markersRoot(input.cwd), sessionId, agentId);
  // A marker's name: area, stack and host names are already safe file names (src/lib/standards.ts). What the session
  // received is not read again. The rest is all read before any of it is recorded: when one file cannot be read, the
  // retry that follows its fix gives it with the others.
  const unread = call.rules.filter(({ kind, name }) => !existsSync(path.join(dir, `${kind}-${name}`)));
  const read = unread.map((rule) => ({ ...rule, body: readStandard(rule.kind, rule.name).body }));
  const fresh = read.filter(({ kind, name }) => claim(dir, `${kind}-${name}`));
  if (fresh.length === 0) return undefined;
  const intro =
    `Honsha stopped this ${call.what} once, so that you read the rules below first. ` +
    "Check it against them, then retry it: the retry passes. They bind the whole item and hold for the rest of " +
    "this session.";
  const sections = fresh.map(
    (rule) => `--- ${rule.kind} ${rule.name} (standards/${rule.kind}s/${rule.name}.md)\n\n${rule.body}`,
  );
  return deny([intro, ...sections].join("\n\n"));
}

/** An edit gets the areas and stacks of the file, in the file's own project: areas first. */
function editCall(input: HookInput): Call | undefined {
  if (input.filePath === undefined) throw new Error("no file path in the hook input");
  const located = locate(path.resolve(input.cwd, input.filePath));
  if (located === undefined) return undefined;
  const map = loadAreaMap();
  const { areas, stacks } = classify([located.file], map, projectOf(located));
  return {
    what: `edit of ${located.file}`,
    rules: [...standards("area", areas.keys(), map.areas), ...standards("stack", stacks.keys(), map.stacks)],
  };
}

/**
 * The project's settings. While they cannot be read, every edit in the project is refused but the one of honsha.json
 * that repairs them, which gets the rules of the kit's map alone.
 */
function projectOf({ root, file }: { root: string; file: string }): ProjectConfig | undefined {
  try {
    return loadProjectConfig(root);
  } catch (error) {
    if (file === PROJECT_FILE) return undefined;
    throw new Error(
      `repair ${PROJECT_FILE} first (its own edit passes): ${errorMessage(error).replace(/\n\s*/g, " ")}`,
      { cause: error },
    );
  }
}

/** A shell command gets the host file the kit's map names for this platform, when the session works in a project. */
function shellCall(cwd: string): Call | undefined {
  const host = loadAreaMap().hosts[process.platform];
  return host !== undefined && projectRoot(cwd) !== undefined
    ? { what: "shell command", rules: [{ kind: "host", name: host }] }
    : undefined;
}

/** The names that have a standards file. The kit has one for each name in `kit`, even when it cannot be read. */
function standards(kind: StandardKind, names: Iterable<string>, kit: object): Call["rules"] {
  return [...names]
    .filter((name) => Object.hasOwn(kit, name) || existsSync(standardPath(kind, name)))
    .map((name) => ({ kind, name }));
}
