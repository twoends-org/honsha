import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { warn } from "../../src/commands/rules/hook.ts";
import { claim, clearSession, markersRoot, sessionDir } from "../../src/commands/rules/markers.ts";
import { loadAreaMap } from "../../src/lib/areas.ts";
import { EXIT } from "../../src/lib/errors.ts";
import type { RunResult } from "../../src/lib/exec.ts";
import { isRecord } from "../../src/lib/json.ts";
import { standardPath } from "../../src/lib/standards.ts";
import { makeRepo, makeTempDir, type TestRepo } from "../helpers/repo.ts";
import { AREA_MAP, HOST, makeKit, PROJECT, STANDARDS, type Kit } from "./delivery/kit.ts";

test("a marker is claimed once per session and per subagent, and clearing a session frees it", (t) => {
  const root = makeTempDir(t);
  const claimed = (session: string, agent?: string): boolean => claim(sessionDir(root, session, agent), "area-secrets");
  assert.equal(claimed("s1"), true);
  assert.equal(claimed("s1"), false);
  assert.equal(claimed("s2"), true);
  assert.equal(claimed("s1", "agent-1"), true);
  assert.equal(claimed("s1", "agent-1"), false);
  clearSession(root, "s1");
  assert.equal(claimed("s1"), true);
  assert.equal(claimed("s1", "agent-1"), true);
  assert.equal(claimed("s2"), false);
});

test("an id that is not a plain name is refused, so it cannot point outside the markers folder", (t) => {
  const root = makeTempDir(t);
  assert.throws(() => sessionDir(root, "../escape", undefined), /unexpected id/);
  assert.throws(() => sessionDir(root, "s1", "a/b"), /unexpected id/);
});

test("the kit has a file for every area, stack and host of its map: `rules` refuses a call while one cannot be read", () => {
  const map = loadAreaMap();
  const named = [["area", Object.keys(map.areas)], ["stack", Object.keys(map.stacks)], ["host", Object.values(map.hosts)]] as const;
  for (const [kind, names] of named) {
    for (const name of names) assert.ok(existsSync(standardPath(kind, name)), `standards/${kind}s/${name}.md`);
  }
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

/** The stderr line of a hook run that failed, which hooks.json's `"onFailure": "block"` makes the refusal's reason. */
function refusal(result: RunResult): string {
  assert.deepEqual([result.code, result.stdout], [EXIT.internal, ""]);
  const fix = "fix what follows (a kit file: update the plugin, then /reload-plugins)";
  assert.ok(result.stderr.startsWith(`honsha rules: cannot decide, so the call is refused; ${fix}: `), result.stderr);
  assert.match(result.stderr, /^[^\n]+\n$/, "one line");
  return result.stderr;
}

interface Call {
  session?: string;
  agent?: string;
}

function editInput(repo: TestRepo, file: string, { session = "s1", agent, tool = "Edit" }: Call & { tool?: string } = {}): object {
  const key = tool === "NotebookEdit" ? "notebook_path" : "file_path";
  return {
    session_id: session,
    ...(agent === undefined ? {} : { agent_id: agent }),
    cwd: repo.dir,
    hook_event_name: "PreToolUse",
    tool_name: tool,
    tool_input: { [key]: path.isAbsolute(file) ? file : path.join(repo.dir, ...file.split("/")) },
  };
}

function edit(kit: Kit, repo: TestRepo, file: string, call: Call & { tool?: string } = {}): string | undefined {
  return denial(kit.hook("rules", editInput(repo, file, call), repo.dir));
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
  assert.match(first ?? "", /^Honsha stopped this edit of src\/a\.ts once, .*the retry passes\. They bind the whole item and hold for the rest of this session\./);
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
  const own = makeRepo(t, { "honsha.json": JSON.stringify({ stacks: ["typescript"], verify: { test: "node --version" }, areas: { billing: ["billing/**"] } }) });
  assert.equal(edit(kit, own, "billing/notes.md"), undefined, "a project's own area without a standards file yet");
  assert.equal(edit(kit, repo, "tool.py"), undefined, "a stack the project does not declare");
  assert.equal(edit(kit, repo, "README.md"), undefined, "no area or stack");
  assert.equal(edit(kit, repo, path.join(makeTempDir(t), "a.ts")), undefined, "a file in no repository");
  assert.equal(edit(kit, repo, path.join(makeRepo(t).dir, "a.ts")), undefined, "a repository that is not a project");
  assert.equal(shell(kit, makeTempDir(t)), undefined, "a shell in no repository");
  assert.equal(shell(kit, makeRepo(t).dir), undefined, "a shell in a repository that is not a project");
  const noHost = makeKit(t);
  writeFileSync(path.join(noHost.root, "standards", "areas.json"), JSON.stringify({ ...AREA_MAP, hosts: {} }));
  assert.equal(shell(noHost, repo.dir), undefined, "no host for this platform in the kit's map");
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
  warn("context: skipped", new Error(`\u{1b}[2J\u{202E}broken${"!".repeat(300)}\nsecond line`));
  t.mock.restoreAll();
  assert.deepEqual(written, [`honsha context: skipped: broken${"!".repeat(189)}… (control or invisible characters removed: 5)\n`]);
});

test("cli: an edit is refused, with the reason, while a checklist of its area cannot be read; the retry after the fix gets all its rules", (t) => {
  const kit = makeKit(t, Object.fromEntries(Object.entries(STANDARDS).filter(([file]) => file !== "areas/input.md")));
  const repo = makeRepo(t, { "honsha.json": PROJECT });
  assert.match(refusal(kit.hook("rules", editInput(repo, "src/api/route.ts"), repo.dir)), /ENOENT.*input\.md/);
  writeFileSync(path.join(kit.root, "standards", "areas", "input.md"), STANDARDS["areas/input.md"] ?? "");
  const rules = edit(kit, repo, "src/api/route.ts");
  assert.match(rules ?? "", /INPUT-BODY[\s\S]*TYPESCRIPT-BODY/, "the stack's rules, readable, were not recorded as received");
});

test("cli: a call whose rules the session already received reads none of them, so it passes when they can no longer be read", (t) => {
  const kit = makeKit(t);
  const repo = makeRepo(t, { "honsha.json": PROJECT });
  assert.match(edit(kit, repo, "src/a.ts") ?? "", /TYPESCRIPT-BODY/);
  assert.match(shell(kit, repo.dir) ?? "", /HOST-BODY/);
  rmSync(path.join(kit.root, "standards", "stacks", "typescript.md"));
  rmSync(path.join(kit.root, "standards", "hosts", `${HOST}.md`));
  assert.deepEqual([edit(kit, repo, "src/b.ts"), shell(kit, repo.dir)], [undefined, undefined]);
  assert.match(refusal(kit.hook("rules", editInput(repo, "src/b.ts", { session: "s2" }), repo.dir)), /typescript\.md/, "another session");
  const command = { session_id: "s2", cwd: repo.dir, tool_name: "Bash", tool_input: { command: "ls" } };
  assert.match(refusal(kit.hook("rules", command, repo.dir)), new RegExp(`ENOENT.*${HOST}\\.md`), "the host file the map names");
});

test("cli: a call is refused, with the reason, when the hook cannot read or record what it needs to decide", (t) => {
  const kit = makeKit(t);
  const broken = makeRepo(t, { "honsha.json": '{ "stacks": [] }' });
  const unreadable = refusal(kit.hook("rules", editInput(broken, "a.ts"), broken.dir));
  assert.match(unreadable, /: repair honsha\.json first \(its own edit passes\): \S*honsha\.json: - "stacks" must be/, "the project's settings");
  assert.equal(edit(kit, broken, "honsha.json"), undefined, "the edit that repairs them is checked with the kit's map alone");

  const repo = makeRepo(t, { "honsha.json": PROJECT });
  for (const input of [{ tool_name: "Edit", tool_input: { file_path: path.join(repo.dir, "a.ts") } }, { tool_name: "Bash", tool_input: { command: "ls" } }]) {
    assert.match(refusal(kit.hook("rules", { cwd: repo.dir, ...input }, repo.dir)), /no session_id/, input.tool_name);
  }
  const pathless = { session_id: "s1", cwd: repo.dir, tool_name: "Write", tool_input: { content: "x" } };
  assert.match(refusal(kit.hook("rules", pathless, repo.dir)), /no file path/, "an edit without its file");

  // The session's markers folder is a file: what reaches the session cannot be recorded.
  mkdirSync(markersRoot(repo.dir), { recursive: true });
  writeFileSync(path.join(markersRoot(repo.dir), "s9"), "");
  assert.match(refusal(kit.hook("rules", editInput(repo, "a.ts", { session: "s9" }), repo.dir)), /EEXIST|ENOTDIR/, "the markers");

  // A folder git cannot read as a repository is not "no repository": its edits and shell commands are refused.
  const unreadableRepo = makeTempDir(t);
  writeFileSync(path.join(unreadableRepo, ".git"), "gitdir: missing\n");
  // git's own wording differs by version ("not a git repository: <gitdir>", "gitfile does not point to a valid
  // repository"); either is git's failure, never the "no repository" answer.
  const gitFailed = /git rev-parse in \S+ failed \(exit 128\): fatal: (?!not a git repository \(or any)/;
  assert.match(refusal(kit.hook("rules", { ...editInput(repo, path.join(unreadableRepo, "a.ts")), cwd: unreadableRepo }, unreadableRepo)), gitFailed, "an edit");
  const command = { session_id: "s1", cwd: unreadableRepo, tool_name: "Bash", tool_input: { command: "ls" } };
  assert.match(refusal(kit.hook("rules", command, unreadableRepo)), gitFailed, "a shell command");

  rmSync(path.join(kit.root, "standards", "areas.json"));
  assert.match(refusal(kit.hook("rules", editInput(repo, "a.ts"), repo.dir)), /areas\.json/, "the kit's area map");
});
