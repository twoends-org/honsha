import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { PLUGIN_ROOT } from "./lib/paths.ts";
import { commitFile, isolateGit, temporaryFolder, temporaryRepository } from "./lib/testing.ts";

isolateGit();

const START = join(PLUGIN_ROOT, "scripts", "start.mjs");
const HOOKS = [
  "hook-start",
  "hook-prompt",
  "hook-edit",
  "hook-agent",
  "hook-agent-stop",
  "hook-schedule",
  "hook-shell",
];

/** Has Node.js say, as the first thing it does, that it is an older one: the plugin's own files know nothing of it. */
const OLDER =
  "data:text/javascript,Object.defineProperty(process,'versions',{value:{...process.versions,node:'20.11.1'}})";

interface Started {
  status: number | null;
  out: string;
  errors: string;
}

/** Starts a script of the plugin's as the hooks and the launchers do, on this Node.js or on one that says it is older. */
function start(script: string, { older = false, input = "", args = [] as string[] } = {}): Started {
  const result = spawnSync(process.execPath, [...(older ? ["--import", OLDER] : []), START, script, ...args], {
    input,
    encoding: "utf8",
  });
  return { status: result.status, out: result.stdout, errors: result.stderr };
}

function project(): string {
  const repository = temporaryRepository();
  commitFile(repository, "honsha.json", "{}\n");
  return repository;
}

const SILENT: Started = { status: 0, out: "", errors: "" };

test("on a Node.js that runs the plugin, a script starts as itself, with what it was given", () => {
  const help = start("cli", { args: ["help"] });
  assert.equal(help.status, 0);
  assert.match(help.out, /^Usage:\n {2}honsha init /);
  assert.match(start("cli", { args: ["no-such-command"] }).errors, /no-such-command/);

  const repository = project();
  const edit = JSON.stringify({
    cwd: repository,
    tool_name: "Edit",
    tool_input: { file_path: join(repository, "a.ts") },
  });
  const refused = start("hook-edit", { input: edit });
  assert.equal(refused.status, 2);
  assert.match(refused.errors, /^honsha: No work is open: main is not a work's branch/);
});

test("on a Node.js too old for the plugin, the command says which one it needs", () => {
  assert.deepEqual(start("cli", { older: true, args: ["doctor"] }), {
    status: 1,
    out: "",
    errors: "honsha: Node.js 26 or later is needed, and this is 20.11.1.\n",
  });
});

test("on a Node.js too old, a session of a project that has joined is told at its start, and its edits are refused", () => {
  const repository = project();
  // From a folder inside the project too, and one that does not exist yet.
  for (const cwd of [repository, join(repository, "src", "deep")]) {
    const input = JSON.stringify({ cwd, tool_name: "Edit", tool_input: { file_path: join(repository, "a.ts") } });
    const told = start("hook-start", { older: true, input });
    assert.equal(told.status, 0);
    assert.equal(told.errors, "");
    assert.match(told.out, /^# Honsha\n/);
    assert.match(told.out, /the plugin cannot run: it needs Node\.js 26 or later, and `node` here is 20\.11\.1/);
    assert.match(told.out, /the git hooks of the repository go on as they are/);
    assert.match(told.out, /Tell the person now/);

    const refused = start("hook-edit", { older: true, input });
    assert.equal(refused.status, 2);
    assert.equal(refused.out, "");
    assert.match(refused.errors, /^honsha: the plugin needs Node\.js 26 or later, and `node` here is 20\.11\.1/);

    // What the other hooks would say they cannot say: they let the session go on.
    for (const hook of HOOKS.filter((each) => each !== "hook-start" && each !== "hook-edit")) {
      assert.deepEqual(start(hook, { older: true, input }), SILENT, hook);
    }
  }
});

test("on a Node.js too old, outside a project that has joined no hook says anything", () => {
  for (const input of [JSON.stringify({ cwd: temporaryFolder() }), "", "not json"]) {
    for (const hook of HOOKS) assert.deepEqual(start(hook, { older: true, input }), SILENT, hook);
  }
});

test("every hook and both launchers start through the one file that an old Node.js can read", () => {
  const declared = JSON.parse(readFileSync(join(PLUGIN_ROOT, "hooks", "hooks.json"), "utf8")) as {
    hooks: Record<string, { hooks: { command: string; args: string[] }[] }[]>;
  };
  const started = Object.values(declared.hooks).flatMap((groups) => groups.flatMap((group) => group.hooks));
  assert.ok(started.length > 0);
  for (const hook of started) {
    assert.equal(hook.command, "node");
    assert.equal(hook.args.length, 2);
    assert.equal(hook.args[0], "${CLAUDE_PLUGIN_ROOT}/scripts/start.mjs");
    assert.ok(HOOKS.includes(hook.args[1] ?? ""), hook.args[1]);
    assert.ok(existsSync(join(PLUGIN_ROOT, "scripts", `${hook.args[1]}.ts`)), hook.args[1]);
  }
  assert.deepEqual([...new Set(started.map((hook) => hook.args[1]))].toSorted(), HOOKS.toSorted());
  assert.match(readFileSync(join(PLUGIN_ROOT, "bin", "honsha"), "utf8"), /scripts\/start\.mjs" cli "\$@"/);
  assert.match(readFileSync(join(PLUGIN_ROOT, "bin", "honsha.cmd"), "utf8"), /scripts\\start\.mjs" cli %\*/);
});

/** What a file of the plugin's says where this pattern finds it. */
const read = (file: string, pattern: RegExp): string | undefined =>
  pattern.exec(readFileSync(join(PLUGIN_ROOT, file), "utf8"))?.[1];

test("the Node.js that the plugin asks for is one, wherever it is written", () => {
  const asked = read("package.json", /"node": ">=(\d+)"/);
  assert.match(asked ?? "", /^\d+$/);
  assert.equal(read("scripts/start.mjs", /^const MINIMUM = (\d+);$/m), asked);
  assert.equal(read("scripts/cli.ts", /^const MINIMUM_NODE = (\d+);$/m), asked);
  assert.equal(read("README.md", /It needs Node\.js (\d+) or later/), asked);
  assert.equal(read("README.md", /scripts run on Node\.js (\d+) or later/), asked);
  assert.equal(read(".github/workflows/check.yml", /node-version: (\d+)$/m), asked);
});
