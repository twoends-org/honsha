import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { PLUGIN_ROOT } from "./paths.ts";
import { spawnSync } from "./programs.ts";
import { temporaryFolder } from "./testing.ts";

interface Started {
  status: number | null;
  out: string;
  errors: string;
}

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
