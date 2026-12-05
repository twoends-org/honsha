// kit-check's checks of the kit's own files: size budgets (design §2 principle 8, §8), each standard's sources,
// the size of the code (src/ and scripts/) and the width of its lines, and the hooks' wiring to the CLI (§4).
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { BUDGET } from "../../lib/budgets.ts";
import { errorMessage } from "../../lib/errors.ts";
import { runOk } from "../../lib/exec.ts";
import { isRecord, readJsonFileIfExists } from "../../lib/json.ts";
import { parseStandard, type Standard } from "../../lib/standards.ts";
import { check, type Check } from "../doctor/checklist.ts";

const LIMITS: [RegExp, number][] = [
  [/^standards\/core\.md$/, BUDGET.coreChars],
  [/^standards\/areas\/[^/]+\.md$/, BUDGET.areaChars],
  [/^standards\/stacks\/[^/]+\.md$/, BUDGET.stackChars],
  [/^standards\/hosts\/[^/]+\.md$/, BUDGET.hostChars],
];

// The wiring design §4 requires: the context at session start; the rules before every edit and every shell command;
// the check of Auto-fix's switch before each of its calls.
const WIRING: { event: string; command: string; tools: string[] }[] = [
  { event: "SessionStart", command: "context", tools: [] },
  { event: "PreToolUse", command: "rules", tools: ["Edit", "Write", "NotebookEdit", "Bash", "PowerShell"] },
  { event: "PreToolUse", command: "monitor", tools: ["mcp__ccd_pr__set_monitor"] },
];

/** The kit's files that exist: tracked ones and new ones git does not ignore. POSIX, relative to the root. */
export function kitFiles(root: string): string[] {
  return runOk("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: root })
    .split("\0")
    .filter((file) => file !== "" && existsSync(path.join(root, file)));
}

/** Two lines: the standards' sizes against their budgets, and their `## Sources` sections. */
export function checkStandards(root: string, files: readonly string[]): Check[] {
  const over: string[] = [];
  const unsourced: string[] = [];
  let measured = 0;
  for (const file of files.filter((name) => /^standards\/.+\.md$/.test(name))) {
    let standard: Standard;
    try {
      standard = parseStandard(readFileSync(path.join(root, file), "utf8"));
    } catch (error) {
      unsourced.push(`${file}: ${errorMessage(error)}`);
      continue;
    }
    if (!standard.sources.some((source) => /^https?:\/\/\S+$/.test(source)))
      unsourced.push(`${file}: needs a last "## Sources" section with at least one URL`);
    const limit = LIMITS.find(([pattern]) => pattern.test(file))?.[1];
    if (limit === undefined) continue;
    measured += 1;
    if (standard.body.length > limit) over.push(`${file}: ${standard.body.length} chars, budget ${limit}`);
  }
  if (!files.includes("standards/core.md")) over.push("standards/core.md is missing");
  return [
    over.length > 0
      ? check("fail", "budgets", "standards over their size budget", over)
      : check("ok", "budgets", `${measured} standards within their size budgets`),
    unsourced.length > 0
      ? check("fail", "sources", "standards without sources", unsourced)
      : check("ok", "sources", "every standards file lists its sources"),
  ];
}

/** The kit's code: its TypeScript in src/ and scripts/, tests aside. */
export function isKitCode(file: string): boolean {
  return /^(src|scripts)\//.test(file) && file.endsWith(".ts") && !file.endsWith(".test.ts");
}

/** A line that is neither blank nor only a comment: comments say why, and the budget should not discourage them. */
export function isCodeLine(line: string): boolean {
  return !/^\s*$/.test(line) && !/^\s*(\/\/|\/\*|\*)/.test(line);
}

/**
 * Two lines: the code's size against its budget, and the width of each of its lines. Past the budget it warns: `pr`
 * flags the growth (design §20). The budget counts lines, so a line over the width, made by joining lines, would look
 * smaller without being simpler.
 */
export function checkCode(root: string, files: readonly string[]): Check[] {
  const sources = files.filter(isKitCode);
  const texts = sources.map((file) => ({ file, text: readFileSync(path.join(root, file), "utf8") }));
  const total = texts.reduce((sum, { text }) => sum + text.split("\n").filter(isCodeLine).length, 0);
  const summary =
    `${total} of ${BUDGET.kitCodeLines} lines in ${sources.length} files of src/ and scripts/ ` +
    `(blank and comment lines not counted)`;
  // A CRLF ending's \r is not part of the line. Characters are UTF-16 units, so an emoji counts as two.
  const wide = texts.flatMap(({ file, text }) =>
    text
      .split(/\r?\n/)
      .flatMap((line, at) =>
        line.length > BUDGET.kitLineChars ? [`${file}:${at + 1}: ${line.length} characters`] : [],
      ),
  );
  return [
    check(total > BUDGET.kitCodeLines ? "warn" : "ok", "code size", summary),
    wide.length > 0
      ? check("fail", "line width", `lines over ${BUDGET.kitLineChars} characters in src/ and scripts/`, wide)
      : check("ok", "line width", `every line of src/ and scripts/ within ${BUDGET.kitLineChars} characters`),
  ];
}

/** hooks/hooks.json runs existing commands of the CLI, wired as design §4 requires. */
export function checkHooks(root: string, files: readonly string[]): Check {
  const value = readJsonFileIfExists(path.join(root, "hooks", "hooks.json"));
  if (!isRecord(value) || !isRecord(value["hooks"]))
    return check("fail", "hooks", 'hooks/hooks.json is missing or has no "hooks" object');
  const hooks = cliHooks(value["hooks"]);
  const problems = hooks
    .filter((hook) => !files.includes(`src/commands/${hook.command}.ts`))
    .map((hook) => `${hook.event}: runs "${hook.command}", which is not a file in src/commands/`);
  if (!files.includes("src/cli.ts")) problems.push("src/cli.ts is missing");
  for (const { event, command, tools } of WIRING) {
    const wired = hooks.filter((hook) => hook.event === event && hook.command === command);
    const missed = tools.filter((tool) => !wired.some((hook) => matches(hook.matcher, tool)));
    if (wired.length === 0) problems.push(`${event} does not run ${command}`);
    else if (missed.length > 0) problems.push(`${event} → ${command} does not match ${missed.join(", ")}`);
  }
  if (problems.length > 0) return check("fail", "hooks", "the hooks are not wired as the design says", problems);
  return check("ok", "hooks", hooks.map((hook) => `${hook.event} → ${hook.command}`).join(", "));
}

/**
 * The command handlers that run src/cli.ts, from `"command": "node", "args": [...]` or a whole command line; `command`
 * is the honsha command each runs, the word after src/cli.ts.
 */
function cliHooks(events: Record<string, unknown>): { event: string; matcher: unknown; command: string }[] {
  return Object.entries(events).flatMap(([event, groups]) =>
    records(groups).flatMap((group) =>
      records(group["hooks"]).flatMap((handler) => {
        const args: unknown[] = Array.isArray(handler["args"]) ? handler["args"] : [];
        const words = [handler["command"], ...args].flatMap((word) =>
          typeof word === "string" ? word.replace(/["']/g, "").split(/\s+/) : [],
        );
        const at = words.findIndex((word) => word.endsWith("src/cli.ts"));
        return handler["type"] === "command" && at !== -1
          ? [{ event, matcher: group["matcher"], command: words[at + 1] ?? "" }]
          : [];
      }),
    ),
  );
}

function records(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

/**
 * Claude Code's matcher as the kit writes it: none, "" or "*" match every tool; otherwise exact tool names of letters,
 * digits, `_` and `-`, separated by `|` or `,`, such as `Edit|Write`. A matcher with any other character, a space
 * included, matches no tool here, so a hook wired that way fails the check: Claude Code reads most such characters as
 * an unanchored regular expression, and its docs do not say whether it trims spaces around a name.
 */
function matches(matcher: unknown, tool: string): boolean {
  if (matcher === undefined || matcher === "" || matcher === "*") return true;
  return typeof matcher === "string" && !/[^\w|,-]/.test(matcher) && matcher.split(/[|,]/).includes(tool);
}
