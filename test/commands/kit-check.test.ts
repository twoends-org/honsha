import assert from "node:assert/strict";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { kitCheck } from "../../src/commands/kit-check.ts";
import { checkHooks, isCodeLine } from "../../src/commands/kit-check/checks.ts";
import { BUDGET } from "../../src/lib/budgets.ts";
import { CliError, EXIT } from "../../src/lib/errors.ts";
import { pnpmDlx } from "../../src/lib/pnpm.ts";
import { KIT_ROOT } from "../../src/lib/paths.ts";
import { makeRepo, makeTempDir, type TestRepo } from "../helpers/repo.ts";

const SOURCES = "\n\n## Sources\n\n- https://example.org/source\n";
const HOOKS = {
  hooks: {
    SessionStart: [
      { hooks: [{ type: "command", command: "node", args: ["${CLAUDE_PLUGIN_ROOT}/src/cli.ts", "context"] }] },
      { hooks: [{ type: "command", command: "node", args: ["${CLAUDE_PLUGIN_ROOT}/src/cli.ts", "context", "--repo"] }] },
    ],
    PreToolUse: [
      { matcher: "Edit|Write|NotebookEdit|Bash|PowerShell", hooks: [{ type: "command", command: "node", args: ["${CLAUDE_PLUGIN_ROOT}/src/cli.ts", "rules"] }] },
      { matcher: "mcp__ccd_pr__set_monitor", hooks: [{ type: "command", command: "node", args: ["${CLAUDE_PLUGIN_ROOT}/src/cli.ts", "monitor"] }] },
    ],
  },
};

function kitFiles(more: Record<string, string> = {}): Record<string, string> {
  return {
    ".claude-plugin/plugin.json": '{ "name": "honsha" }\n',
    "package.json": '{ "name": "honsha", "devDependencies": { "typescript": "7.0.2" } }\n',
    "standards/core.md": `# Core rules\n\n- Rule.${SOURCES}`,
    "standards/areas/secrets.md": `# Secrets\n\n- Item.${SOURCES}`,
    "standards/stacks/typescript.md": `# TypeScript\n\n- Choice.${SOURCES}`,
    "standards/hosts/windows.md": `# Windows\n\n- Trap.${SOURCES}`,
    "hooks/hooks.json": JSON.stringify(HOOKS),
    "src/cli.ts": "// The entry.\nexport const cli = 1;\n",
    "src/commands/context.ts": 'export const summary = "c";\n',
    "src/commands/rules.ts": 'export const summary = "r";\n',
    "src/commands/monitor.ts": 'export const summary = "m";\n',
    ...more,
  };
}

function makeKit(t: Parameters<typeof makeRepo>[0], more: Record<string, string> = {}): TestRepo {
  return makeRepo(t, kitFiles(more));
}

/** The kit's checks; Prettier, run by pnpm dlx, finds nothing unless the test runs the real one. */
async function check(kit: TestRepo, dlx: typeof pnpmDlx = () => Promise.resolve({ code: 0, stdout: "", stderr: "", timedOut: false })) {
  let text = "";
  const code = await kitCheck(kit.dir, (more) => (text += more), dlx);
  return { code, text };
}

test("a kit within its budgets and wired passes", async (t) => {
  const { code, text } = await check(makeKit(t));
  assert.equal(code, EXIT.ok, text);
  for (const line of ["ok    budgets: 4 standards", "ok    sources", `ok    code size: 4 of ${BUDGET.kitCodeLines} lines`, "ok    dependencies: no runtime dependencies", "ok    processes", "ok    hooks: SessionStart → context, SessionStart → context --repo, PreToolUse → rules, PreToolUse → monitor\n"]) {
    assert.ok(text.includes(line), `${line}\n${text}`);
  }
});

test("an area or a host file over its budget fails", async (t) => {
  const over = `\n\n${"x".repeat(4001)}${SOURCES}`;
  const { code, text } = await check(makeKit(t, { "standards/areas/input.md": `# Input${over}`, "standards/hosts/linux.md": `# Linux${over}` }));
  assert.equal(code, EXIT.failed);
  assert.match(text, /fail  budgets[^\n]*\n\s+standards\/areas\/input\.md: \d+ chars, budget 4000\n\s+standards\/hosts\/linux\.md: \d+ chars, budget 4000/);
});

test("a standard without sources, or with sources before another section, fails", async (t) => {
  const kit = makeKit(t, {
    "standards/areas/input.md": "# Input\n\n- Item.\n",
    "standards/stacks/go.md": `# Go${SOURCES}\n## Later\n`,
    "standards/hosts/macos.md": "# macOS\n\n## Sources\n\n- not a link\n",
  });
  const { code, text } = await check(kit);
  assert.equal(code, EXIT.failed);
  assert.match(text, /standards\/areas\/input\.md: needs a last "## Sources" section/);
  assert.match(text, /standards\/stacks\/go\.md: ## Sources must be the last section/);
  assert.match(text, /standards\/hosts\/macos\.md: needs a last "## Sources" section with at least one URL/);
});

test("code lines leave out blank and comment lines, and the code of src/ and scripts/ past its budget warns", async (t) => {
  assert.equal("// why\n/**\n * doc\n */\nconst a = 1;\n\n  return a; // trailing\n".split("\n").filter(isCodeLine).length, 2);
  // The fixture kit's own code is 4 lines, so these files put it 4 lines over the budget; the tests are not counted.
  const more = { "src/big.ts": "x();\n".repeat(BUDGET.kitCodeLines - 1000), "scripts/big.ts": "z();\n".repeat(1000), "test/big.test.ts": "y();\n".repeat(5000) };
  const { code, text } = await check(makeKit(t, more));
  assert.equal(code, EXIT.ok, "a signal, not a wall: `pr` flags the growth");
  assert.ok(text.includes(`warn  code size: ${BUDGET.kitCodeLines + 4} of ${BUDGET.kitCodeLines} lines in 6 files of src/ and scripts/`), text);
});

test("a line of src/ or scripts/ over 120 characters fails, named by file and line; one of 120 passes", async (t) => {
  // A CRLF ending's \r is not counted, nor are the tests' lines.
  const fits = await check(makeKit(t, { "scripts/fits.ts": `// ${"x".repeat(117)}\r\nf();\r\n` }));
  assert.equal(fits.code, EXIT.ok, fits.text);
  assert.ok(fits.text.includes("ok    line width: every line of src/ and scripts/ within 120 characters"), fits.text);
  const more = { "src/wide.ts": `f();\n${"x".repeat(121)}\n`, "test/wide.test.ts": `${"y".repeat(200)}\n` };
  const over = await check(makeKit(t, more));
  assert.equal(over.code, EXIT.failed);
  assert.match(over.text, /fail  line width: lines over 120 characters in src\/ and scripts\/\n +src\/wide\.ts:2: 121 characters\n/);
  assert.ok(!over.text.includes("test/wide.test.ts"), over.text);
});

test("a file of src/ or scripts/ that Prettier 3.10.1 at 120 columns would lay out otherwise fails, named; one as it prints passes", async (t) => {
  const kit = makeKit(t, { "scripts/fits.ts": 'export const fits = { a: 1, b: "two" };\n' });
  const fits = await check(kit, pnpmDlx);
  assert.equal(fits.code, EXIT.ok, fits.text);
  assert.ok(fits.text.includes("ok    layout: 5 files of src/ and scripts/ as Prettier 3.10.1 prints them at 120\n"), fits.text);
  // Joined within 120 characters, or quoted otherwise; a test file is not checked.
  writeFileSync(path.join(kit.dir, "src", "joined.ts"), "export function f(): number {\n  return 1; }\n");
  writeFileSync(path.join(kit.dir, "scripts", "quotes.ts"), "export const q = 'single';\n");
  mkdirSync(path.join(kit.dir, "test"));
  writeFileSync(path.join(kit.dir, "test", "loose.test.ts"), "export const t = 'loose'\n");
  const over = await check(kit, pnpmDlx);
  assert.equal(over.code, EXIT.failed);
  const fix = "pnpm dlx --package=prettier@3.10.1 prettier --print-width=120 --no-config --no-editorconfig --write <file>";
  assert.ok(over.text.includes(`fail  layout: files Prettier would lay out otherwise; fix each with ${fix}\n`), over.text);
  assert.match(over.text, /<file>\n +scripts\/quotes\.ts\n +src\/joined\.ts\n/);
  // Prettier's own error, on a file it cannot parse, fails the line too.
  writeFileSync(path.join(kit.dir, "src", "broken.ts"), "export const = ;\n");
  const broken = await check(kit, pnpmDlx);
  assert.equal(broken.code, EXIT.failed);
  assert.match(broken.text, /fail  layout: prettier failed \(exit 2\)/);
});


test("a hook that runs a missing command fails", async (t) => {
  const hooks = { hooks: { Stop: [{ hooks: [{ type: "command", command: "node", args: ["${CLAUDE_PLUGIN_ROOT}/src/cli.ts", "nope"] }] }] } };
  const { code, text } = await check(makeKit(t, { "hooks/hooks.json": JSON.stringify(hooks) }));
  assert.equal(code, EXIT.failed);
  assert.match(text, /fail  hooks[^\n]*\n\s+Stop: runs "nope", which is not a file in src\/commands\//);
  assert.match(text, /SessionStart does not run context\n\s+SessionStart does not run context --repo\n\s+PreToolUse does not run rules\n\s+PreToolUse does not run monitor/);
});

test("a runtime dependency, or child_process or a shell outside the files that start programs, fails", async (t) => {
  for (const field of ["dependencies", "optionalDependencies", "peerDependencies"]) {
    const { code, text } = await check(makeKit(t, { "package.json": JSON.stringify({ [field]: { "left-pad": "1.3.0" } }) }));
    assert.equal(code, EXIT.failed, field);
    assert.ok(text.includes(`fail  dependencies: the kit has runtime dependencies: Node runs it with none\n        ${field}\n`), text);
  }
  const allowed = 'import { spawnSync } from "node:child_process";\nexport const x = spawnSync;\n';
  const fine = await check(makeKit(t, { "src/lib/exec.ts": allowed, "src/cli.ts": allowed, "src/commands/host/shim.ts": allowed, "test/a.test.ts": allowed }));
  assert.equal(fine.code, EXIT.ok, fine.text);
  const { code, text } = await check(
    makeKit(t, {
      "src/commands/a.ts": "import { execFile } from 'child_process';\nexport const a = execFile;\n",
      "src/commands/b.ts": "export const b = { shell: true };\n",
      "scripts/c.ts": 'export const c = await import("node:child_process");\n',
      "src/commands/d.ts": "// Programs start through exec.ts, never child_process directly.\nexport const d = 1;\n",
    }),
  );
  assert.equal(code, EXIT.failed);
  const outside = "fail  processes: child_process or a shell outside src/lib/exec.ts, src/cli.ts, src/commands/host/shim.ts\n";
  assert.ok(text.includes(`${outside}        scripts/c.ts\n        src/commands/a.ts\n        src/commands/b.ts\nok`), text);
});

test("the rules hook must match every edit tool and both shells, in either command form", (t) => {
  const root = makeTempDir(t);
  const files = Object.keys(kitFiles());
  const wiring = (...matchers: string[]) => {
    const rules = matchers.map((matcher) => ({ matcher, hooks: [{ type: "command", command: 'node "${CLAUDE_PLUGIN_ROOT}/src/cli.ts" rules' }] }));
    const monitor = HOOKS.hooks.PreToolUse.slice(1);
    mkdirSync(path.join(root, "hooks"), { recursive: true });
    writeFileSync(path.join(root, "hooks", "hooks.json"), JSON.stringify({ hooks: { ...HOOKS.hooks, PreToolUse: [...rules, ...monitor] } }));
    return checkHooks(root, files);
  };
  const edits = wiring("Edit|Write|NotebookEdit");
  assert.equal(edits.status, "fail");
  assert.deepEqual(edits.details, ["PreToolUse → rules does not match Bash, PowerShell"]);
  assert.equal(wiring("Edit|Write|NotebookEdit", "Bash|PowerShell").status, "ok");
  assert.equal(wiring("Edit,Write,NotebookEdit", "Bash|PowerShell").status, "ok", "names separated by commas");
  assert.equal(wiring("*").status, "ok");
  assert.deepEqual(wiring("Edit|Write|NotebookEdit|Bash|PowerShel").details, ["PreToolUse → rules does not match PowerShell"]);
  // A space, or a regular expression, makes a matcher match no tool here.
  const all = ["PreToolUse → rules does not match Edit, Write, NotebookEdit, Bash, PowerShell"];
  assert.deepEqual(wiring("Edit, Write, NotebookEdit", "Bash | PowerShell").details, all);
  assert.deepEqual(wiring("Edit|Write|NotebookEdit|Bash|Power.*").details, all);
  assert.deepEqual(wiring("^(Edit|Write|NotebookEdit|Bash|PowerShell)$").details, all);
});

test("the monitor hook must match Auto-fix's switch by its exact name", (t) => {
  const root = makeTempDir(t);
  const files = Object.keys(kitFiles());
  const wiring = (matcher: string) => {
    const [rules] = HOOKS.hooks.PreToolUse;
    const monitor = { matcher, hooks: [{ type: "command", command: "node", args: ["${CLAUDE_PLUGIN_ROOT}/src/cli.ts", "monitor"] }] };
    mkdirSync(path.join(root, "hooks"), { recursive: true });
    writeFileSync(path.join(root, "hooks", "hooks.json"), JSON.stringify({ hooks: { ...HOOKS.hooks, PreToolUse: [rules, monitor] } }));
    return checkHooks(root, files);
  };
  assert.equal(wiring("mcp__ccd_pr__set_monitor").status, "ok");
  assert.deepEqual(wiring("mcp__ccd_pr__.*").details, ["PreToolUse → monitor does not match mcp__ccd_pr__set_monitor"]);
  assert.deepEqual(wiring("mcp__ccd_pr__set_monitors").details, ["PreToolUse → monitor does not match mcp__ccd_pr__set_monitor"]);
});

test("the kit's own hooks.json is wired as the design says", () => {
  const commands = readdirSync(path.join(KIT_ROOT, "src", "commands")).filter((name) => name.endsWith(".ts"));
  const wiring = checkHooks(KIT_ROOT, ["src/cli.ts", ...commands.map((name) => `src/commands/${name}`)]);
  assert.equal(wiring.status, "ok", wiring.details.join("\n"));
});

test("kit-check refuses a repository that is not the kit: it needs both the plugin manifest and core", async (t) => {
  const repo = makeRepo(t);
  await assert.rejects(kitCheck(repo.dir, () => {}), CliError);
  const files = kitFiles();
  for (const missing of [".claude-plugin/plugin.json", "standards/core.md"]) {
    const kit = makeRepo(t, Object.fromEntries(Object.entries(files).filter(([file]) => file !== missing)));
    await assert.rejects(kitCheck(kit.dir, () => {}), /is not the kit: kit-check runs in the kit's repository/, missing);
  }
});
