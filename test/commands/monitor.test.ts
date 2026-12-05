import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { MAX_INPUT, runHook } from "../../src/commands/rules/hook.ts";
import { EXIT } from "../../src/lib/errors.ts";
import type { RunResult } from "../../src/lib/exec.ts";
import { isRecord } from "../../src/lib/json.ts";
import { makeRepo, makeTempDir } from "../helpers/repo.ts";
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

/** A session's folder: a repository whose origin is the PR's. */
function session(t: TestContext, origin = "https://github.com/example-org/example.git"): string {
  const repo = makeRepo(t);
  repo.git("remote", "add", "origin", origin);
  return repo.dir;
}

function call(kit: Kit, cwd: string, toolInput: unknown): string | undefined {
  const input = { session_id: "s1", cwd, hook_event_name: "PreToolUse", tool_name: TOOL, tool_input: toolInput };
  return refusal(kit.hook("monitor", input, cwd));
}

test("cli: a set_monitor call with Auto-fix's and auto-archive's parameters passes", (t) => {
  const kit = makeKit(t);
  const cwd = session(t);
  assert.equal(call(kit, cwd, { auto_fix: true, address_comments: true, auto_archive_on_close: true, url: PR }), undefined);
  assert.equal(call(kit, cwd, { auto_fix: false, url: PR }), undefined, "some of them");
});

test("cli: a set_monitor call with any other parameter is refused, and so is one whose parameters cannot be read", (t) => {
  const kit = makeKit(t);
  const cwd = session(t);
  assert.equal(call(kit, cwd, { auto_fix: true, url: PR, merge: true }), REFUSED);
  assert.equal(call(kit, cwd, { auto_fix: true, url: PR, Auto_Fix: true }), REFUSED, "names are compared exactly");
  assert.equal(call(kit, cwd, JSON.parse('{ "auto_fix": true, "__proto__": { "merge": true } }')), REFUSED, "an own __proto__ key");
  for (const input of [undefined, null, "auto_fix", ["auto_fix"]]) assert.equal(call(kit, cwd, input), REFUSED, String(input));
  assert.equal(refusal(kit.hook("monitor", "not an object", cwd)), REFUSED, "a hook input that is not an object");
});

test("cli: a set_monitor call is refused unless its switches are booleans and its url a pull request of the origin", (t) => {
  const kit = makeKit(t);
  const cwd = session(t);
  const values = "Honsha refused this call: set_monitor switches with true or false.";
  const others = "Honsha refused this call: set_monitor's url must be a pull request of example-org/example.";
  assert.equal(call(kit, cwd, { auto_fix: true }), undefined, "no url: the session's own pull request");
  assert.equal(call(kit, cwd, { auto_fix: true, url: PR.replace("example-org/example", "Example-Org/EXAMPLE") }), undefined);
  const urls = [
    "https://github.com/other-org/example/pull/1",
    "https://github.com/example-org/other/pull/1",
    `${PR}/files`,
    PR.replace("https:", "http:"),
    PR.replace("/pull/1", "/pull/0"),
    PR.replace("/pull/1", "/issues/1"),
    `${PR}\n`,
    [PR],
  ];
  for (const url of urls) assert.equal(call(kit, cwd, { auto_fix: true, url }), others, JSON.stringify(url));
  for (const value of ["true", 1, null, { on: true }]) {
    assert.equal(call(kit, cwd, { auto_fix: value, url: PR }), values, JSON.stringify(value));
    assert.equal(call(kit, cwd, { auto_fix: value }), values, `${JSON.stringify(value)} without a url`);
  }
});

test("cli: a set_monitor call with a url from a folder whose origin is not on GitHub cannot be decided: the hook exits 70", (t) => {
  const kit = makeKit(t);
  const cwd = session(t, "https://example.org/example.git");
  const result = kit.hook("monitor", { session_id: "s1", cwd, tool_name: TOOL, tool_input: { auto_fix: true, url: PR } }, cwd);
  assert.deepEqual([result.code, result.stdout], [EXIT.internal, ""]);
  assert.match(result.stderr, /^honsha monitor: cannot decide, .*: origin is not a github\.com repository/);
  assert.equal(call(kit, cwd, { auto_fix: true }), undefined, "without a url the origin is not read");
});

test("cli: a monitor that cannot run exits with a failure, not 0", (t) => {
  const kit = makeKit(t);
  const cwd = makeTempDir(t);
  rmSync(path.join(kit.root, "src", "commands", "rules", "hook.ts"));
  const result = kit.hook("monitor", { session_id: "s1", cwd, tool_name: TOOL, tool_input: { auto_fix: true } }, cwd);
  assert.deepEqual([result.code, result.stdout], [EXIT.internal, ""]);
});

test("cli: a hook input over the cap is not read further: monitor and rules refuse the call, context goes on", (t) => {
  const kit = makeKit(t);
  const cwd = makeTempDir(t);
  const padding = "x".repeat(MAX_INPUT);
  const inputs = {
    monitor: { session_id: "s1", cwd, tool_name: TOOL, tool_input: { auto_fix: true, url: PR }, padding },
    rules: { session_id: "s1", cwd, tool_name: "Write", tool_input: { file_path: path.join(cwd, "a.ts"), content: padding } },
  };
  for (const [hook, input] of Object.entries(inputs)) {
    const result = kit.hook(hook === "rules" ? "rules" : "monitor", input, cwd);
    assert.deepEqual([result.code, result.stdout], [EXIT.internal, ""], hook);
    assert.match(result.stderr, new RegExp(`^honsha ${hook}: cannot decide, [^\\n]*: the hook input is over ${MAX_INPUT} bytes\\n$`), hook);
  }
  const context = kit.hook("context", { session_id: "s1", cwd, source: "startup", padding }, cwd);
  assert.deepEqual([context.code, context.stdout, context.stderr], [EXIT.ok, "", `honsha context: skipped: the hook input is over ${MAX_INPUT} bytes\n`]);
});

test("an internal error exits with the hook's own failure code after one stderr line: 70 for monitor and rules, 0 for context", async (t) => {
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
  const codes = [await runHook("monitor", broken, EXIT.internal), await runHook("context", broken)];
  t.mock.restoreAll();
  assert.deepEqual(codes, [EXIT.internal, EXIT.ok]);
  const refused = "cannot decide, so the call is refused; fix what follows (a kit file: update the plugin, then /reload-plugins)";
  assert.deepEqual(written, [`honsha monitor: ${refused}: broken\n`, "honsha context: skipped: broken\n"]);
});
