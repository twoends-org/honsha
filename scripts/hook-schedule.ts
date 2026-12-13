// The PreToolUse hook of the tools by which a session schedules a message for itself: a wake, or a prompt that the
// platform sends it at a time. Such a message reaches the hook of the person's message as plain text, so this one
// writes its text down, and that one does not take it for the person's word. It prints nothing. It ends with code 2,
// and the reason on stderr, to refuse the one wake whose text it cannot write down, and, where the session is in a
// project that has joined or was started in one, a call whose input it cannot read; an error of its own ends it with
// code 1, which is shown without stopping the call.

import { git } from "./lib/git.ts";
import { endHook, readInput, unreadRefusal } from "./lib/hook.ts";
import { findProjectRoot } from "./lib/paths.ts";
import { noteScheduled } from "./lib/project.ts";

interface HookInput {
  cwd?: unknown;
  tool_input?: { prompt?: unknown } | null;
}

/**
 * A prompt that holds a name of the platform's, as `<<autonomous-loop-dynamic>>`: when the wake comes the platform
 * sends its own text in its place, which is not the one that was scheduled and may change with a version.
 */
function isThePlatforms(prompt: string): boolean {
  return /<<[^<>\s]+>>/.test(prompt);
}

/**
 * The projects that the message may reach: the one of the folder that the session is in, and the one that it was
 * started in, which it may have left for now.
 */
function projects(cwd: unknown): string[] {
  const folders = [typeof cwd === "string" && cwd !== "" ? cwd : process.cwd(), process.env.CLAUDE_PROJECT_DIR ?? ""];
  const roots = folders.flatMap((folder) => (folder === "" ? [] : (findProjectRoot(folder) ?? [])));
  return [...new Set(roots)].filter((root) => git(root, "rev-parse", "--git-dir") !== null);
}

function refusal(): string | null {
  const read = readInput();
  if (read === null) {
    // Without its input the hook knows the folder that it runs in, and the one that the session was started in.
    const folders = [process.cwd(), process.env.CLAUDE_PROJECT_DIR ?? ""];
    return unreadRefusal("write down the text that you schedule", folders);
  }
  const input = read as HookInput;
  const prompt = input.tool_input?.prompt;
  const roots = typeof prompt === "string" ? projects(input.cwd) : [];
  if (typeof prompt !== "string" || roots.length === 0) return null;
  if (isThePlatforms(prompt)) {
    return "the prompt of this wake holds a name between `<<` and `>>`, which the platform replaces with a text of its own when the wake comes: nothing tells that text from a message of the person's, and a work stops for their word. Schedule a prompt in your own words, without it.";
  }
  for (const root of roots) noteScheduled(root, prompt);
  return null;
}

endHook("the schedule hook failed, and the call goes on", refusal);
