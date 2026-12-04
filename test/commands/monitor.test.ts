import assert from "node:assert/strict";
import { readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { ALLOW_RULES } from "../../src/commands/host/permissions.ts";
import { runHook } from "../../src/commands/rules/hook.ts";
import { EXIT } from "../../src/lib/errors.ts";
import type { RunResult } from "../../src/lib/exec.ts";
import { isRecord } from "../../src/lib/json.ts";
import { KIT_ROOT } from "../../src/lib/paths.ts";
import { makeTempDir } from "../helpers/repo.ts";
import { makeKit, type Kit } from "./delivery/kit.ts";

const TOOL = "mcp__ccd_pr__set_monitor";
const PR = "https://github.com/example-org/example/pull/1";
const REFUSED = "Honsha refused this call: set_monitor may carry only auto_fix, address_comments, auto_archive_on_close, url.";

/** The deny reason of a hook run that refused the call, or undefined when it let the call pass. */
function refusal(result: RunResult): string | undefined {
  assert.deepEqual([result.code, result.stderr], [EXIT.ok, ""]);
  if (result.stdout === "") return undefined;
  const output: unknown = JSON.parse(result.stdout);
  const hook = isRecord(output) ? output["hookSpecificOutput"] : undefined;
  assert.ok(isRecord(hook));
  assert.deepEqual([hook["hookEventName"], hook["permissionDecision"]], ["PreToolUse", "deny"]);
  const reason = hook["permissionDecisionReason"];
  assert.ok(typeof reason === "string");
  return reason;
}

function call(kit: Kit, cwd: string, toolInput: unknown): string | undefined {
  const input = { session_id: "s1", cwd, hook_event_name: "PreToolUse", tool_name: TOOL, tool_input: toolInput };
  return refusal(kit.hook("monitor", input, cwd));
}

test("cli: a set_monitor call with Auto-fix's and auto-archive's parameters passes", (t) => {
  const kit = makeKit(t);
  const cwd = makeTempDir(t);
  assert.equal(call(kit, cwd, { auto_fix: true, address_comments: true, auto_archive_on_close: true, url: PR }), undefined);
  assert.equal(call(kit, cwd, { auto_fix: false, url: PR }), undefined, "some of them");
});

test("cli: a set_monitor call with any other parameter is refused, and so is one whose parameters cannot be read", (t) => {
  const kit = makeKit(t);
  const cwd = makeTempDir(t);
  assert.equal(call(kit, cwd, { auto_fix: true, url: PR, merge: true }), REFUSED);
  assert.equal(call(kit, cwd, { auto_fix: true, url: PR, Auto_Fix: true }), REFUSED, "names are compared exactly");
  assert.equal(call(kit, cwd, JSON.parse('{ "auto_fix": true, "__proto__": { "merge": true } }')), REFUSED, "an own __proto__ key");
  for (const input of [undefined, null, "auto_fix", ["auto_fix"]]) assert.equal(call(kit, cwd, input), REFUSED, String(input));
  assert.equal(refusal(kit.hook("monitor", "not an object", cwd)), REFUSED, "a hook input that is not an object");
});

test("cli: a monitor that cannot run exits with a failure, not 0", (t) => {
  const kit = makeKit(t);
  const cwd = makeTempDir(t);
  rmSync(path.join(kit.root, "src", "commands", "rules", "hook.ts"));
  const result = kit.hook("monitor", { session_id: "s1", cwd, tool_name: TOOL, tool_input: { auto_fix: true } }, cwd);
  assert.deepEqual([result.code, result.stdout], [EXIT.internal, ""]);
});

test("an internal error exits with the hook's own failure code after one stderr line: 70 for monitor, 0 for rules", async (t) => {
  const tty = process.stdin.isTTY;
  // As in a terminal: the hook reads no input.
  process.stdin.isTTY = true;
  t.after(() => {
    process.stdin.isTTY = tty;
  });
  const written: string[] = [];
  t.mock.method(process.stderr, "write", (chunk: string) => {
    written.push(chunk);
    return true;
  });
  const broken = (): never => {
    throw new Error("broken");
  };
  const codes = [await runHook("monitor", broken, EXIT.internal), await runHook("rules", broken)];
  t.mock.restoreAll();
  assert.deepEqual(codes, [EXIT.internal, EXIT.ok]);
  assert.deepEqual(written, ["honsha monitor: failed: broken\n", "honsha rules: skipped: broken\n"]);
});

test("hooks.json runs monitor on each tool that host setup allows, and a failure of the hook blocks the call", () => {
  const config: unknown = JSON.parse(readFileSync(path.join(KIT_ROOT, "hooks", "hooks.json"), "utf8"));
  assert.ok(isRecord(config) && isRecord(config["hooks"]) && Array.isArray(config["hooks"]["PreToolUse"]));
  const groups: unknown[] = config["hooks"]["PreToolUse"];
  for (const tool of ALLOW_RULES) {
    const handler = { type: "command", command: "node", args: ["${CLAUDE_PLUGIN_ROOT}/src/cli.ts", "monitor"], timeout: 15, onFailure: "block" };
    assert.deepEqual(groups.filter((group) => isRecord(group) && group["matcher"] === tool), [{ matcher: tool, hooks: [handler] }]);
  }
});
