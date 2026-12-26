import assert from "node:assert/strict";
import { spawnSync } from "./programs.ts";
import { copyFileSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { PLUGIN_ROOT } from "./paths.ts";
import { commitFile, isolateGit, temporaryFolder, temporaryRepository } from "./testing.ts";

isolateGit();

const START = join(PLUGIN_ROOT, "base", "start.mjs");
const HOOKS = ["hook-start", "hook-edit", "hook-agent", "hook-agent-stop", "hook-shell"];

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
  assert.match(help.out, /^Usage:\n {2}honsha /);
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

test("on a Node.js too old, a repository inside a project's folder has not joined by the profile above it", () => {
  const inside = join(project(), "inside");
  mkdirSync(join(inside, "src"), { recursive: true });
  writeFileSync(join(inside, ".git"), "gitdir: elsewhere\n");
  const input = JSON.stringify({ cwd: join(inside, "src") });
  for (const hook of HOOKS) assert.deepEqual(start(hook, { older: true, input }), SILENT, hook);
});

test("on a Node.js too old, a folder whose profile is a link has not joined, as on one that runs the plugin", () => {
  const folder = temporaryRepository();
  // A junction, which Windows lets anyone make; elsewhere a link to a folder.
  symlinkSync(temporaryFolder(), join(folder, "honsha.json"), "junction");
  const input = JSON.stringify({ cwd: folder, tool_name: "Edit", tool_input: { file_path: join(folder, "a.ts") } });
  for (const hook of HOOKS) assert.deepEqual(start(hook, { older: true, input }), SILENT, hook);
});

test("on a Node.js too old, a folder whose profile is a link to another's profile has not joined either", (t) => {
  const folder = temporaryRepository();
  try {
    symlinkSync(join(project(), "honsha.json"), join(folder, "honsha.json"), "file");
  } catch {
    t.skip("this machine lets no link be made");
    return;
  }
  const input = JSON.stringify({ cwd: folder, tool_name: "Edit", tool_input: { file_path: join(folder, "a.ts") } });
  for (const hook of HOOKS) assert.deepEqual(start(hook, { older: true, input }), SILENT, hook);
});

test("every hook and the three launchers start through the one file that an old Node.js can read", () => {
  const declared = JSON.parse(readFileSync(join(PLUGIN_ROOT, "hooks", "hooks.json"), "utf8")) as {
    hooks: Record<string, { hooks: { command: string; args: string[] }[] }[]>;
  };
  const started = Object.values(declared.hooks).flatMap((groups) => groups.flatMap((group) => group.hooks));
  assert.ok(started.length > 0);
  for (const hook of started) {
    assert.equal(hook.command, "node");
    assert.equal(hook.args.length, 2);
    assert.equal(hook.args[0], "${CLAUDE_PLUGIN_ROOT}/base/start.mjs");
    assert.ok(HOOKS.includes(hook.args[1] ?? ""), hook.args[1]);
    assert.ok(existsSync(join(PLUGIN_ROOT, "base", `${hook.args[1]}.ts`)), hook.args[1]);
  }
  assert.deepEqual([...new Set(started.map((hook) => hook.args[1]))].toSorted(), HOOKS.toSorted());
  assert.match(readFileSync(join(PLUGIN_ROOT, "bin", "honsha"), "utf8"), /base\/start\.mjs" cli "\$@"/);
  assert.match(readFileSync(join(PLUGIN_ROOT, "bin", "honsha.cmd"), "utf8"), /base\\start\.mjs" cli %\*/);
  // PowerShell's own: it starts Node.js itself, with the arguments as it holds them, and hands on what is piped to it.
  const ofPowerShell = readFileSync(join(PLUGIN_ROOT, "bin", "honsha.ps1"), "utf8");
  assert.match(ofPowerShell, /'base\\start\.mjs'/);
  assert.deepEqual(ofPowerShell.match(/& node \$start cli @given/g)?.length, 2);
  assert.match(ofPowerShell, /^exit \$LASTEXITCODE\n$/m);
  // What is piped goes on in UTF-8 by an encoding that .NET made: one that New-Object gave is wrapped, and Windows
  // PowerShell 5.1 then takes it for none and writes ASCII, a `?` for each letter outside it.
  assert.match(ofPowerShell, /^\$OutputEncoding = \[System\.Text\.UTF8Encoding\]::new\(\$false\)$/m);
  assert.doesNotMatch(ofPowerShell, /New-Object/);
  // How it writes an argument for a PowerShell that hands on its double quotes as they are: the lines that the test
  // below holds to a model of Windows. A change of one is a change of the other.
  assert.ok(ofPowerShell.includes("$old = $PSVersionTable.PSVersion.Major -lt 6\n"));
  assert.ok(ofPowerShell.includes(`        elseif ($old -and $one -match '\\s') {\n`));
  assert.ok(
    ofPowerShell.includes(
      `            $kept = $one -replace '(\\\\*)"', '$1$1""' -replace '(\\\\+)\\z', '$1$1'\n` +
        `            '"' + $kept + '"'\n`,
    ),
  );
  assert.ok(ofPowerShell.includes(`        else { $one -replace '(\\\\*)"', '$1$1\\"' }\n`));
  // Windows PowerShell 5.1 reads a file with no mark as the system's own code page: ASCII reads alike in each.
  assert.doesNotMatch(ofPowerShell, /[^\n\x20-\x7e]/);
});

/**
 * The arguments that a program of Windows reads in a line, as the C runtime that Node.js is built with splits it:
 * backslashes count only before a double quote, and inside quotes two double quotes are one.
 */
function readByWindows(line: string): string[] {
  const read: string[] = [];
  let at = 0;
  for (;;) {
    while (line[at] === " " || line[at] === "\t") at += 1;
    if (at >= line.length) return read;
    let argument = "";
    let quoted = false;
    for (;;) {
      let slashes = 0;
      for (; line[at] === "\\"; at += 1) slashes += 1;
      let copied = true;
      if (line[at] === '"') {
        if (slashes % 2 === 0) {
          if (quoted && line[at + 1] === '"') at += 1;
          else {
            copied = false;
            quoted = !quoted;
          }
        }
        slashes = Math.floor(slashes / 2);
      }
      argument += "\\".repeat(slashes);
      if (at >= line.length || (!quoted && (line[at] === " " || line[at] === "\t"))) break;
      if (copied) argument += line[at];
      at += 1;
    }
    read.push(argument);
  }
}

/**
 * Whether a PowerShell that hands on double quotes as they are puts quotes of its own around an argument: where a
 * space stands after an even number of double quotes. `escaped` says whether it leaves out of the count a quote that
 * follows a backslash, as a newer PowerShell does and Windows PowerShell 5.1 does not.
 */
function quotedByPowerShell(argument: string, escaped: boolean): boolean {
  let quotes = 0;
  let needed = false;
  for (let at = 0; at < argument.length; at += 1) {
    if (argument[at] === '"' && !(escaped && argument[at - 1] === "\\")) quotes += 1;
    else if (/\s/.test(argument[at] ?? "") && quotes % 2 === 0) needed = true;
  }
  return needed;
}

/** What bin/honsha.ps1 makes of an argument for such a PowerShell, by the patterns that the test above holds. */
function writtenByLauncher(argument: string, old: boolean): string {
  if (argument === "") return '""';
  if (old && /\s/.test(argument)) {
    return `"${argument.replaceAll(/(\\*)"/g, '$1$1""').replace(/(\\+)$/, "$1$1")}"`;
  }
  return argument.replaceAll(/(\\*)"/g, '$1$1\\"');
}

test("an argument reaches the program whole by the launcher's patterns, as each PowerShell counts its quotes", () => {
  const whole = [
    "plain",
    "",
    "two words",
    'say "hi" & whoami',
    'x="a b"',
    '"a b"',
    '5" disk',
    'a "b c" d "e"',
    "end\\",
    "two end\\",
    "two end\\\\",
    'no\\"space',
    'quote"at"end"',
    "a\tb",
    "line\nend\\",
    "--title=it's",
    // A backslash right before a double quote, and a space after them.
    'a\\"b c',
    'in C:\\"my dir"\\ now',
    'ends \\"',
  ];
  for (const argument of whole) {
    // Windows PowerShell counts every double quote, and adds its own quotes with nothing else: the launcher's writing
    // leaves it no need of them.
    const old = writtenByLauncher(argument, true);
    assert.equal(quotedByPowerShell(old, false), false, argument);
    assert.deepEqual(readByWindows(`node ${old} next`), ["node", argument, "next"], `${argument}, old`);
    // A newer PowerShell set to do as the old one leaves out a quote after a backslash, and doubles the backslashes
    // before the quote that it adds.
    const written = writtenByLauncher(argument, false);
    const line = quotedByPowerShell(written, true) ? `"${written.replace(/(\\+)$/, "$1$1")}"` : written;
    assert.deepEqual(readByWindows(`node ${line} next`), ["node", argument, "next"], `${argument}, newer`);
  }
});

test(
  "on Windows, the launcher starts the Node.js of the PATH, not a program that the folder it runs in holds as node",
  { skip: process.platform === "win32" ? false : "only Windows looks for a program in the folder it runs in" },
  () => {
    const VARIABLE = "NoDefaultCurrentDirectoryInExePath";
    // A plugin of its own around a copy of the launcher, whose start.mjs says what it was started with.
    const plugin = temporaryFolder();
    mkdirSync(join(plugin, "bin"));
    mkdirSync(join(plugin, "base"));
    const launcher = join(plugin, "bin", "honsha.cmd");
    copyFileSync(join(PLUGIN_ROOT, "bin", "honsha.cmd"), launcher);
    writeFileSync(
      join(plugin, "base", "start.mjs"),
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
    mkdirSync(join(above, "base"));
    mkdirSync(folder);
    writeFileSync(join(above, "base", "start.mjs"), 'console.log(JSON.stringify(["planted"]));\n');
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
  assert.equal(read("base/start.mjs", /^const MINIMUM = (\d+);$/m), asked);
  // The README names it more than once, in sentences of its own: each number that it gives Node.js is this one.
  const readme = readFileSync(join(PLUGIN_ROOT, "README.md"), "utf8");
  const named = [...readme.matchAll(/Node\.js (?:is older than )?(\d+)/g)].map((found) => found[1]);
  assert.ok(named.length > 0);
  assert.deepEqual([...new Set(named)], [asked]);
  assert.equal(read(".github/workflows/check.yml", /node-version: (\d+)$/m), asked);
});
