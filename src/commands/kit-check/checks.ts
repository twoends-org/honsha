// kit-check's checks of the kit's own files: size budgets (design §2 principle 8, §8), each standard's sources,
// the size of the code (src/ and scripts/), its layout and the width of its lines, its runtime (no dependency, no
// shell), and the hooks' wiring (§4).
import { existsSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { BUDGET } from "../../lib/budgets.ts";
import { errorMessage } from "../../lib/errors.ts";
import { failure, runOk } from "../../lib/exec.ts";
import { visibleLine } from "../../lib/invisible.ts";
import { isRecord, readJsonFileIfExists } from "../../lib/json.ts";
import { toPosix, withTempDir } from "../../lib/paths.ts";
import { batches, type pnpmDlx } from "../../lib/pnpm.ts";
import { parseStandard, type Standard } from "../../lib/standards.ts";
import { check, type Check } from "../doctor/checklist.ts";

const LIMITS: [RegExp, number][] = [
  [/^standards\/core\.md$/, BUDGET.coreChars],
  [/^standards\/areas\/[^/]+\.md$/, BUDGET.areaChars],
  [/^standards\/stacks\/[^/]+\.md$/, BUDGET.stackChars],
  [/^standards\/hosts\/[^/]+\.md$/, BUDGET.hostChars],
];

// The wiring design §4 requires: the context at session start, the kit's string and the repository's; the rules before
// every edit and every shell command; the check of Auto-fix's switch before each of its calls. `command` is the words
// after src/cli.ts.
const WIRING: { event: string; command: string; tools: string[] }[] = [
  { event: "SessionStart", command: "context", tools: [] },
  { event: "SessionStart", command: "context --repo", tools: [] },
  { event: "PreToolUse", command: "rules", tools: ["Edit", "Write", "NotebookEdit", "Bash", "PowerShell"] },
  { event: "PreToolUse", command: "monitor", tools: ["mcp__ccd_pr__set_monitor"] },
];

// Node runs the kit with no runtime dependency, and the kit starts programs through src/lib/exec.ts, without a shell
// but for the command lines a project declares (§4). Two other files start a program themselves: cli.ts hands a
// command over through a pipe on a fourth file descriptor, which exec.ts does not offer; host/shim.ts is the text of a
// script that runs outside the kit, so it cannot import exec.ts.
const RUNTIME_FIELDS = [
  "dependencies",
  "optionalDependencies",
  "peerDependencies",
  "bundleDependencies",
  "bundledDependencies",
];
const STARTS_PROGRAMS = ["src/lib/exec.ts", "src/cli.ts", "src/commands/host/shim.ts"];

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

/** Two lines: package.json's runtime dependencies, and the code that reaches child_process or a shell elsewhere. */
export function checkRuntime(root: string, files: readonly string[]): Check[] {
  const manifest = readJsonFileIfExists(path.join(root, "package.json"));
  const fields = isRecord(manifest)
    ? RUNTIME_FIELDS.filter((field) => {
        const value = manifest[field];
        return Array.isArray(value) ? value.length > 0 : isRecord(value) && Object.keys(value).length > 0;
      })
    : ["package.json is missing, or not an object"];
  const spawning = files
    .filter((file) => isKitCode(file) && !STARTS_PROGRAMS.includes(file))
    .filter((file) =>
      /["'](?:node:)?child_process["']|shell:\s*true/.test(readFileSync(path.join(root, file), "utf8")),
    );
  return [
    fields.length > 0
      ? check("fail", "dependencies", "the kit has runtime dependencies: Node runs it with none", fields)
      : check("ok", "dependencies", "no runtime dependencies"),
    spawning.length > 0
      ? check("fail", "processes", `child_process or a shell outside ${STARTS_PROGRAMS.join(", ")}`, spawning)
      : check("ok", "processes", "programs start through src/lib/exec.ts"),
  ];
}

// The layout the code budget counts (design §20): Prettier 3.10.1 at 120 columns, through `pnpm dlx` (lib/pnpm.ts),
// not a dependency of the kit. From an empty folder, on absolute paths, without config files: nothing of the
// repository or above it changes the layout. The width check keeps what Prettier leaves as it is: comments, strings.
const PRETTIER = ["--package=prettier@3.10.1", "prettier", "--print-width=120", "--no-config", "--no-editorconfig"];

/** The code of src/ and scripts/ as Prettier prints it; one detail line per file it would change. */
export async function checkLayout(root: string, files: readonly string[], dlx: typeof pnpmDlx): Promise<Check> {
  const sources = files.filter(isKitCode);
  // Prettier names each file relative to its working folder: both in long form, without 8.3 short names (`NAME~1`).
  const base = realpathSync.native(root);
  const changed = await withTempDir("honsha-layout-", async (dir) => {
    const cwd = realpathSync.native(dir);
    const named: string[] = [];
    for (const batch of batches(sources.map((file) => path.join(base, file)))) {
      const result = await dlx([...PRETTIER, "--list-different", ...batch], { cwd, timeoutMs: 600_000 });
      // Exit 1 lists the files that differ, one path per line; any other failure is Prettier's own error.
      const lines = result.stdout.split(/\r?\n/).filter((line) => line !== "");
      if (result.code !== 0 && (result.code !== 1 || lines.length === 0)) throw failure("prettier", result);
      named.push(...lines.map((line) => visibleLine(toPosix(path.relative(base, path.resolve(cwd, line))))));
    }
    return named;
  });
  if (changed.length === 0)
    return check("ok", "layout", `${sources.length} files of src/ and scripts/ as Prettier 3.10.1 prints them at 120`);
  const fix = `pnpm dlx ${PRETTIER.join(" ")} --write <file>`;
  return check("fail", "layout", `files Prettier would lay out otherwise; fix each with ${fix}`, changed);
}

/** hooks/hooks.json runs existing commands of the CLI, wired as design §4 requires. */
export function checkHooks(root: string, files: readonly string[]): Check {
  const value = readJsonFileIfExists(path.join(root, "hooks", "hooks.json"));
  if (!isRecord(value) || !isRecord(value["hooks"]))
    return check("fail", "hooks", 'hooks/hooks.json is missing or has no "hooks" object');
  const hooks = cliHooks(value["hooks"]);
  const problems = hooks
    .filter((hook) => !files.includes(`src/commands/${hook.command.split(" ")[0] ?? ""}.ts`))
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
 * is the honsha command each runs with its arguments, the words after src/cli.ts.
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
          ? [{ event, matcher: group["matcher"], command: words.slice(at + 1).join(" ") }]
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
