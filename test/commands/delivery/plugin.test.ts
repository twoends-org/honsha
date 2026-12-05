// The plugin's wiring: the manifest, the marketplace and the hooks.
import assert from "node:assert/strict";
import { test } from "node:test";
import path from "node:path";
import { ALLOW_RULES, rulesChange } from "../../../src/commands/host/permissions.ts";
import { EXIT } from "../../../src/lib/errors.ts";
import { runSync } from "../../../src/lib/exec.ts";
import { isRecord, readJsonFile } from "../../../src/lib/json.ts";
import { kitPath, KIT_ROOT } from "../../../src/lib/paths.ts";
import { makeTempDir } from "../../helpers/repo.ts";

// Exec form (a program and its arguments, no shell). SessionStart has no matcher, so it runs for startup, resume,
// clear, compact and fork, twice: Claude Code caps each string on its own, so core and the repository's part each
// have one. PreToolUse runs on file edits and on both shells, and on each tool the kit's rules allow,
// and a failure of either PreToolUse hook blocks the call.
const CONTEXT = { type: "command", command: "node", args: ["${CLAUDE_PLUGIN_ROOT}/src/cli.ts", "context"], timeout: 30 };
const REPO = { ...CONTEXT, args: [...CONTEXT.args, "--repo"] };
const RULES = { type: "command", command: "node", args: ["${CLAUDE_PLUGIN_ROOT}/src/cli.ts", "rules"], timeout: 15, onFailure: "block" };
const MONITOR = { type: "command", command: "node", args: ["${CLAUDE_PLUGIN_ROOT}/src/cli.ts", "monitor"], timeout: 15, onFailure: "block" };

test("SessionStart runs `honsha context` and `honsha context --repo`; PreToolUse runs `honsha rules` on edits and shells, `honsha monitor` on allowed tools", () => {
  assert.deepEqual(readJsonFile(kitPath("hooks", "hooks.json")), {
    hooks: {
      SessionStart: [{ hooks: [CONTEXT] }, { hooks: [REPO] }],
      PreToolUse: [
        { matcher: "Edit|Write|NotebookEdit|Bash|PowerShell", hooks: [RULES] },
        ...ALLOW_RULES.map((matcher) => ({ matcher, hooks: [MONITOR] })),
      ],
    },
  });
});

test("the hooks, as wired, exit 0 and stay silent outside a project, on a call they let through", (t) => {
  const folder = makeTempDir(t);
  // A Claude Code user folder that has the kit's rules already: `context` writes none, and never the host's.
  const claudeDir = makeTempDir(t);
  rulesChange(path.join(claudeDir, "settings.json"))?.apply();
  const env = { ...process.env, CLAUDE_CONFIG_DIR: claudeDir };
  for (const [hook, input] of [
    [CONTEXT, { session_id: "s1", cwd: folder, source: "startup" }],
    [REPO, { session_id: "s1", cwd: folder, source: "startup" }],
    [RULES, { session_id: "s1", cwd: folder, tool_name: "Write", tool_input: { file_path: `${folder}/a.ts` } }],
    [RULES, { session_id: "s1", cwd: folder, tool_name: "Bash", tool_input: { command: "ls" } }],
    [MONITOR, { session_id: "s1", cwd: folder, tool_name: "mcp__ccd_pr__set_monitor", tool_input: { auto_fix: true } }],
  ] as const) {
    const argv = hook.args.map((arg) => arg.replace("${CLAUDE_PLUGIN_ROOT}", KIT_ROOT));
    const result = runSync(process.execPath, argv, { cwd: folder, env, input: JSON.stringify(input) });
    assert.deepEqual([result.code, result.stdout, result.stderr], [EXIT.ok, "", ""], JSON.stringify(input));
  }
});

test("the plugin is named honsha and has no version, so every merge to main is a version", () => {
  const manifest = readJsonFile(kitPath(".claude-plugin", "plugin.json"));
  assert.ok(isRecord(manifest));
  assert.equal(manifest["name"], "honsha");
  assert.equal(manifest["version"], undefined);
  assert.equal(typeof manifest["description"], "string");
});

test("the repository is its own marketplace, listing the plugin at its root", () => {
  const marketplace = readJsonFile(kitPath(".claude-plugin", "marketplace.json"));
  assert.ok(isRecord(marketplace) && isRecord(marketplace["owner"]) && Array.isArray(marketplace["plugins"]));
  assert.equal(typeof marketplace["name"], "string");
  assert.equal(typeof marketplace["owner"]["name"], "string");
  assert.deepEqual(
    marketplace["plugins"].map((plugin: unknown) => isRecord(plugin) && [plugin["name"], plugin["source"], plugin["version"]]),
    [["honsha", "./", undefined]],
  );
});
