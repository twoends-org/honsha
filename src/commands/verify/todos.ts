// A to-do marker the change adds names an existing issue of the repository, as the word in capitals followed by
// `(#123)`: anything else left for later is a follow-up in the PR. Read on the lines the committed change adds,
// Markdown aside, since a document may name the word. On the host each issue is looked up with gh, as the agent. CI
// checks the form alone: its verify step holds no token, since it runs the project's own commands, and `pr` pushes
// only commits whose verify passed on the host. The word is spelled in parts here, so that this file holds no marker.
import { programMessage } from "../../lib/exec.ts";
import { originRepo } from "../../lib/gh.ts";
import { diffText } from "../../lib/git.ts";
import { visibleLine } from "../../lib/invisible.ts";
import { quoted } from "../../lib/quoted.ts";
import { failed, passed, type Context, type StepResult } from "./step.ts";

const MARKER = /\bTO[D]O\b(?:\(#(\d{1,9})\))?/g;
const NAMED = ["TO", "DO(#123)"].join("");

export async function checkTodos(ctx: Context): Promise<StepResult> {
  const bare: string[] = [];
  const named = new Map<string, string>();
  for (const { file, line, text } of addedLines(diffText(ctx.root, ctx.base))) {
    if (file.endsWith(".md")) continue;
    for (const match of text.matchAll(MARKER)) {
      const place = `${visibleLine(file)}:${line}`;
      if (match[1] === undefined) bare.push(`${place}: names no issue, as ${NAMED}`);
      else if (!named.has(match[1])) named.set(match[1], place);
    }
  }
  const missing: string[] = [];
  if (!ctx.ci && named.size > 0) {
    const repo = originRepo(ctx.root);
    for (const [number, place] of named) {
      const args = ["api", `repos/${repo}/issues/${number}`, "--jq", ".pull_request == null"];
      const result = await ctx.io.run("gh", args, { cwd: ctx.root, timeoutMs: 60_000 });
      const at = `${place}: #${number} of ${repo}`;
      if (result.code !== 0) missing.push(`${at} not found: ${quoted(programMessage(result))}`);
      else if (result.stdout.trim() !== "true") missing.push(`${at} is a pull request`);
    }
  }
  const found = [...bare, ...missing];
  const checked = ctx.ci ? "the form checked; the issues are looked up on the host" : "each names an existing issue";
  if (found.length === 0) return passed("todos", `${named.size} issues named by added markers: ${checked}`);
  const what = "added markers that name no existing issue: name one, or make it a follow-up in the PR";
  return failed("todos", what, found);
}

/** The lines a diff adds, with their file and line number. */
function addedLines(diff: string): { file: string; line: number; text: string }[] {
  const added: { file: string; line: number; text: string }[] = [];
  // A file's header runs from its `diff --git` line to its first hunk: only there is `+++ ` the file's name.
  let [file, line, header] = ["", 0, false];
  for (const text of diff.split(/\r?\n/)) {
    if (text.startsWith("diff --git ")) header = true;
    else if (header && text.startsWith("+++ ")) file = text.slice(4).replace(/^b\//, "");
    else if (text.startsWith("@@ ")) [line, header] = [Number.parseInt(/\+(\d+)/.exec(text)?.[1] ?? "0", 10), false];
    else if (header) continue;
    else if (text.startsWith("+")) added.push({ file, line: line++, text: text.slice(1) });
    else if (text.startsWith(" ")) line += 1;
  }
  return added;
}
