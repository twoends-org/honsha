import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { rmdirSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { warn } from "../../src/commands/rules/hook.ts";
import { claim, clearSession, markersRoot } from "../../src/commands/rules/markers.ts";
import { EXIT } from "../../src/lib/errors.ts";
import type { RunResult } from "../../src/lib/exec.ts";
import { isRecord } from "../../src/lib/json.ts";
import { makeRepo, makeTempDir, type TestRepo } from "../helpers/repo.ts";
import { HOST, makeKit, PROJECT, STANDARDS, type Kit } from "./delivery/kit.ts";

test("a marker is claimed once per session and per subagent, and clearing a session frees it", (t) => {
  const root = makeTempDir(t);
  assert.equal(claim(root, "s1", undefined, "area-secrets"), true);
  assert.equal(claim(root, "s1", undefined, "area-secrets"), false);
  assert.equal(claim(root, "s2", undefined, "area-secrets"), true);
  assert.equal(claim(root, "s1", "agent-1", "area-secrets"), true);
  assert.equal(claim(root, "s1", "agent-1", "area-secrets"), false);
  clearSession(root, "s1");
  assert.equal(claim(root, "s1", undefined, "area-secrets"), true);
  assert.equal(claim(root, "s1", "agent-1", "area-secrets"), true);
  assert.equal(claim(root, "s2", undefined, "area-secrets"), false);
});

test("an id that is not a plain name is refused, so it cannot point outside the markers folder", (t) => {
  const root = makeTempDir(t);
  assert.throws(() => claim(root, "../escape", undefined, "area-secrets"), /unexpected id/);
  assert.throws(() => claim(root, "s1", "a/b", "area-secrets"), /unexpected id/);
});

/** The deny reason of a hook run that stopped the call, or undefined when it let the call pass. */
function denial(result: RunResult): string | undefined {
  assert.deepEqual([result.code, result.stderr], [EXIT.ok, ""]);
  if (result.stdout === "") return undefined;
  const output: unknown = JSON.parse(result.stdout);
  const hook = isRecord(output) ? output["hookSpecificOutput"] : undefined;
  assert.ok(isRecord(hook));
  assert.equal(hook["hookEventName"], "PreToolUse");
  assert.equal(hook["permissionDecision"], "deny");
  const reason = hook["permissionDecisionReason"];
  assert.ok(typeof reason === "string");
  return reason;
}

interface Call {
  session?: string;
  agent?: string;
}

function edit(kit: Kit, repo: TestRepo, file: string, { session = "s1", agent, tool = "Edit" }: Call & { tool?: string } = {}): string | undefined {
  const key = tool === "NotebookEdit" ? "notebook_path" : "file_path";
  const input = {
    session_id: session,
    ...(agent === undefined ? {} : { agent_id: agent }),
    cwd: repo.dir,
    hook_event_name: "PreToolUse",
    tool_name: tool,
    tool_input: { [key]: path.isAbsolute(file) ? file : path.join(repo.dir, ...file.split("/")) },
  };
  return denial(kit.hook("rules", input, repo.dir));
}

function shell(kit: Kit, cwd: string, { session = "s1", agent, tool = "Bash" }: Call & { tool?: "Bash" | "PowerShell" } = {}): string | undefined {
  const input = {
    session_id: session,
    ...(agent === undefined ? {} : { agent_id: agent }),
    cwd,
    hook_event_name: "PreToolUse",
    tool_name: tool,
    tool_input: { command: "git status" },
  };
  return denial(kit.hook("rules", input, cwd));
}

test("cli: the first edit in each area or stack is denied once with its rules, then passes", (t) => {
  const kit = makeKit(t);
  const repo = makeRepo(t, { "honsha.json": PROJECT, "src/a.ts": "export {};\n" });

  const first = edit(kit, repo, "src/a.ts");
  assert.match(first ?? "", /^Honsha stopped this edit of src\/a\.ts once, .*the retry passes/);
  assert.match(first ?? "", /--- stack typescript \(standards\/stacks\/typescript\.md\)\n\n# TypeScript\n\nTYPESCRIPT-BODY/);
  assert.doesNotMatch(first ?? "", /SECRETS-BODY|INPUT-BODY|HOST-BODY/);
  assert.equal(edit(kit, repo, "src/a.ts"), undefined, "the retry passes");

  const api = edit(kit, repo, "src/api/route.ts", { tool: "Write" });
  assert.match(api ?? "", /INPUT-BODY/);
  assert.doesNotMatch(api ?? "", /TYPESCRIPT-BODY/, "a stack already delivered is not repeated");
  const both = edit(kit, repo, "src/api/route.ts", { session: "s2" });
  assert.match(both ?? "", /--- area input \(standards\/areas\/input\.md\)\n\n# Input\n\nINPUT-BODY[\s\S]*--- stack typescript/, "another session; areas first");

  assert.match(edit(kit, repo, "config/new/.env.local", { tool: "Write" }) ?? "", /SECRETS-BODY/, "a file in a new folder");
  assert.match(edit(kit, repo, "api/notes.ipynb", { tool: "NotebookEdit", session: "s3" }) ?? "", /INPUT-BODY/, "a notebook, by its path");
  assert.match(edit(kit, repo, "src/a.ts", { agent: "agent-1" }) ?? "", /TYPESCRIPT-BODY/, "a subagent");
  assert.equal(edit(kit, repo, "src/a.ts", { agent: "agent-1" }), undefined);
});

test("cli: the first shell command in a project is denied once with the host file, per session and subagent", (t) => {
  const kit = makeKit(t);
  const repo = makeRepo(t, { "honsha.json": PROJECT });

  const first = shell(kit, repo.dir);
  assert.match(first ?? "", /^Honsha stopped this shell command once, .*the retry passes/);
  assert.match(first ?? "", new RegExp(`--- host ${HOST} \\(standards/hosts/${HOST}\\.md\\)\\n\\n# Host\\n\\nHOST-BODY: quote paths\\.$`));
  assert.equal(shell(kit, repo.dir), undefined, "the retry passes");
  assert.equal(shell(kit, repo.dir, { tool: "PowerShell" }), undefined, "once for both shells");
  assert.match(shell(kit, repo.dir, { tool: "PowerShell", session: "s2" }) ?? "", /HOST-BODY/, "another session");
  assert.match(shell(kit, repo.dir, { agent: "agent-1" }) ?? "", /HOST-BODY/, "a subagent");
  assert.doesNotMatch(edit(kit, repo, "src/a.ts") ?? "", /HOST-BODY/, "an edit gets its own rules only");
});

test("cli: after a compaction the rules of edits and shell commands are delivered again", (t) => {
  const kit = makeKit(t);
  const repo = makeRepo(t, { "honsha.json": PROJECT });
  assert.notEqual(edit(kit, repo, "src/a.ts"), undefined);
  assert.notEqual(shell(kit, repo.dir), undefined);
  assert.deepEqual([edit(kit, repo, "src/a.ts"), shell(kit, repo.dir)], [undefined, undefined]);
  kit.hook("context", { session_id: "s1", cwd: repo.dir, source: "compact" }, repo.dir);
  assert.match(edit(kit, repo, "src/a.ts") ?? "", /TYPESCRIPT-BODY/);
  assert.match(shell(kit, repo.dir) ?? "", /HOST-BODY/);
});

test("cli: calls pass without rules when no standards apply", (t) => {
  const kit = makeKit(t);
  const repo = makeRepo(t, { "honsha.json": PROJECT });
  assert.equal(edit(kit, repo, "package.json"), undefined, "an area without a standards file");
  assert.equal(edit(kit, repo, "tool.py"), undefined, "a stack the project does not declare");
  assert.equal(edit(kit, repo, "README.md"), undefined, "no area or stack");
  assert.equal(edit(kit, repo, path.join(makeTempDir(t), "a.ts")), undefined, "a file in no repository");
  assert.equal(edit(kit, repo, path.join(makeRepo(t).dir, "a.ts")), undefined, "a repository that is not a project");
  assert.equal(shell(kit, makeTempDir(t)), undefined, "a shell in no repository");
  assert.equal(shell(kit, makeRepo(t).dir), undefined, "a shell in a repository that is not a project");
  const noHost = makeKit(t, Object.fromEntries(Object.entries(STANDARDS).filter(([file]) => !file.startsWith("hosts/"))));
  assert.equal(shell(noHost, repo.dir), undefined, "no host file for this platform");
});

test("cli: the file's own project decides, whatever the session's folder", (t) => {
  const kit = makeKit(t);
  const project = makeRepo(t, { "honsha.json": PROJECT });
  const folder = makeTempDir(t);
  // The session's folder is in no repository, so its markers go to the OS temp folder: a unique session.
  const session = randomUUID();
  const root = markersRoot(folder);
  t.after(() => {
    clearSession(root, session);
    // Only when empty: a real session may keep markers there too.
    for (const dir of [root, path.dirname(root)]) {
      try {
        rmdirSync(dir);
      } catch {
        break;
      }
    }
  });
  const input = { session_id: session, cwd: folder, tool_name: "Edit", tool_input: { file_path: path.join(project.dir, "src", "a.ts") } };
  assert.match(kit.hook("rules", input, folder).stdout, /TYPESCRIPT-BODY/);
  assert.equal(kit.hook("rules", input, folder).stdout, "");
});

test("a hook's stderr line quotes the error: its first line, capped, without control and invisible characters", (t) => {
  const written: string[] = [];
  t.mock.method(process.stderr, "write", (chunk: string) => {
    written.push(chunk);
    return true;
  });
  warn("rules: skipped", new Error(`\u{1b}[2J\u{202E}broken${"!".repeat(300)}\nsecond line`));
  t.mock.restoreAll();
  assert.deepEqual(written, [`honsha rules: skipped: broken${"!".repeat(189)}… (control or invisible characters removed: 5)\n`]);
});

test("cli: on an internal error the call passes with a stderr note", (t) => {
  const kit = makeKit(t);
  const broken = makeRepo(t, { "honsha.json": '{ "stacks": [] }' });
  const bad = kit.hook("rules", { session_id: "s1", cwd: broken.dir, tool_input: { file_path: path.join(broken.dir, "a.ts") } }, broken.dir);
  assert.deepEqual([bad.code, bad.stdout], [EXIT.ok, ""]);
  assert.match(bad.stderr, /^honsha rules: skipped: .+\n$/);

  const repo = makeRepo(t, { "honsha.json": PROJECT });
  for (const input of [{ tool_name: "Edit", tool_input: { file_path: path.join(repo.dir, "a.ts") } }, { tool_name: "Bash", tool_input: { command: "ls" } }]) {
    const anonymous = kit.hook("rules", { cwd: repo.dir, ...input }, repo.dir);
    assert.deepEqual([anonymous.code, anonymous.stdout], [EXIT.ok, ""]);
    assert.match(anonymous.stderr, /no session_id/);
  }
});
