import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { PLUGIN_ROOT } from "./lib/paths.ts";
import { commitFile, isolateGit, temporaryFolder, temporaryRepository } from "./lib/testing.ts";

isolateGit();

const START = join(PLUGIN_ROOT, "scripts", "start.mjs");
const HOOKS = ["hook-start", "hook-prompt", "hook-edit", "hook-agent", "hook-agent-stop", "hook-shell"];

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
  assert.match(help.out, /^ {2}honsha work clear$/m);
  // Refused before it reads any folder: what follows the command is never taken for anything.
  assert.match(start("cli", { args: ["work", "clear", "now"] }).errors, /`honsha work clear` takes nothing after it/);
  assert.match(help.out, /^ {2}honsha work update$/m);
  assert.match(start("cli", { args: ["work", "update", "now"] }).errors, /`honsha work update` takes nothing after it/);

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

test(
  "on Windows, the launcher starts the Node.js of the PATH, not a program that the folder it runs in holds as node",
  { skip: process.platform === "win32" ? false : "only Windows looks for a program in the folder it runs in" },
  () => {
    const VARIABLE = "NoDefaultCurrentDirectoryInExePath";
    // A plugin of its own around a copy of the launcher, whose start.mjs says what it was started with.
    const plugin = temporaryFolder();
    mkdirSync(join(plugin, "bin"));
    mkdirSync(join(plugin, "scripts"));
    const launcher = join(plugin, "bin", "honsha.cmd");
    copyFileSync(join(PLUGIN_ROOT, "bin", "honsha.cmd"), launcher);
    writeFileSync(
      join(plugin, "scripts", "start.mjs"),
      [
        `const variable = process.env.${VARIABLE} ?? null;`,
        "console.log(JSON.stringify({ variable, args: process.argv.slice(2), names: Object.keys(process.env) }));",
        "process.exitCode = Number(process.argv.at(-1));",
      ].join("\n"),
    );
    // A project's folder that plants a node and, one folder up, a start.mjs of its own. A harmless program of the
    // system stands in for the planted node: it prints the user's name.
    const above = temporaryFolder();
    const folder = join(above, "below");
    mkdirSync(join(above, "scripts"));
    mkdirSync(folder);
    writeFileSync(join(above, "scripts", "start.mjs"), 'console.log(JSON.stringify(["planted"]));\n');
    copyFileSync(join(process.env.SystemRoot ?? "", "System32", "whoami.exe"), join(folder, "node.exe"));

    /** What the plugin's start.mjs said: the variable, its arguments, and the variables that cmd was not given. */
    interface Said {
      variable: string | null;
      args: string[];
      added: string[];
    }

    /** Runs a line in cmd, in that folder, with the launcher on the PATH, on a host that says this of the variable. */
    const inFolder = (host: string | undefined, line: string): Started & { said: () => Said } => {
      const env = Object.fromEntries(
        Object.entries(process.env).filter(([name]) => ![VARIABLE.toLowerCase(), "path"].includes(name.toLowerCase())),
      );
      env.Path = `${join(plugin, "bin")};${process.env.PATH ?? ""}`;
      // cmd gives itself a PROMPT where it is given none.
      env.PROMPT = "$P$G";
      if (host !== undefined) env[VARIABLE] = host;
      const ran = spawnSync(process.env.ComSpec ?? "", ["/d", "/s", "/c", `"${line}"`], {
        cwd: folder,
        env,
        encoding: "utf8",
        windowsVerbatimArguments: true,
      });
      const given = new Set(Object.keys(env).map((name) => name.toLowerCase()));
      const said = (): Said => {
        const { variable, args, names } = JSON.parse(ran.stdout.split(/\r?\n/)[0] ?? "") as Said & { names: string[] };
        return { variable, args, added: names.filter((name) => !given.has(name.toLowerCase())) };
      };
      return { status: ran.status, out: ran.stdout, errors: ran.stderr, said };
    };

    // Where the host said nothing, the launcher says it, with a value that the plugin knows for its own; it hands
    // Node.js no other variable of its own.
    const told = inFolder(undefined, `"${launcher}" help "two words" 3`);
    assert.equal(told.status, 3, told.out + told.errors);
    assert.deepEqual(told.said(), { variable: "honsha", args: ["cli", "help", "two words", "3"], added: [VARIABLE] });
    // Where the host said it, its word stays.
    const kept = inFolder("1", `"${launcher}" help 0`);
    assert.equal(kept.status, 0, kept.out + kept.errors);
    assert.deepEqual(kept.said(), { variable: "1", args: ["cli", "help", "0"], added: [] });
    // Called by its name in quotes, where cmd's %~dp0 names the current folder, it still starts the plugin's start.mjs.
    const quoted = inFolder(undefined, `"honsha" help "two words" 4`);
    assert.equal(quoted.status, 4, quoted.out + quoted.errors);
    assert.deepEqual(quoted.said(), { variable: "honsha", args: ["cli", "help", "two words", "4"], added: [VARIABLE] });
    // The cmd that calls the launcher is left as it was.
    const after = `if defined ${VARIABLE} (echo set) else (echo unset)`;
    const called = inFolder(undefined, `call "honsha" help 0 & ${after}`);
    assert.equal(called.status, 0, called.out + called.errors);
    assert.deepEqual(called.said(), { variable: "honsha", args: ["cli", "help", "0"], added: [VARIABLE] });
    assert.equal(called.out.split(/\r?\n/)[1], "unset");
  },
);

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
