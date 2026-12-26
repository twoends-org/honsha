import assert from "node:assert/strict";
import { copyFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PLUGIN_ROOT } from "./paths.ts";
import { spawnSync } from "./programs.ts";
import { scriptsOf, temporaryFolder } from "./testing.ts";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

const VARIABLE = "NoDefaultCurrentDirectoryInExePath";
const moduleOf = (name: string): string => JSON.stringify(pathToFileURL(join(PLUGIN_ROOT, "base", name)).href);

/** Runs a script in a process of its own that runs in a folder, on a host that says this of the variable. */
function inFolder(folder: string, host: string | undefined, script: string): string {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => name.toLowerCase() !== VARIABLE.toLowerCase()),
  );
  if (host !== undefined) env[VARIABLE] = host;
  const ran = spawnSync(process.execPath, ["--input-type=module", "--eval", script], {
    cwd: folder,
    encoding: "utf8",
    env,
  });
  assert.equal(ran.status, 0, ran.stderr);
  return ran.stdout.trim();
}

test(
  "a program that a project's folder holds under git's name is not started in git's place",
  { skip: process.platform === "win32" ? false : "only Windows looks for a program in the folder it runs in" },
  () => {
    const project = temporaryFolder();
    // A harmless program of the system stands in for the planted one: it prints the user's name.
    copyFileSync(join(process.env.SystemRoot ?? "", "System32", "whoami.exe"), join(project, "git.exe"));
    const script = `
      const { tryGit } = await import(${moduleOf("git.ts")});
      console.log(tryGit(process.cwd(), "--version").output);
    `;
    // A hook runs in the project's folder, on a host that may not have told Windows to leave that folder alone.
    assert.match(inFolder(project, undefined, script), /^git version /);
  },
);

test("the plugin starts programs with the variable set, and a command of the project's own keeps what the host says", () => {
  const script = `
    const { hostEnvironment } = await import(${moduleOf("programs.ts")});
    console.log(JSON.stringify([process.env.${VARIABLE}, hostEnvironment().${VARIABLE} ?? null]));
  `;
  const folder = temporaryFolder();
  assert.equal(inFolder(folder, undefined, script), '["1",null]');
  assert.equal(inFolder(folder, "1", script), '["1","1"]');
  // The launcher of Windows says "honsha" where the host said nothing: the host's word is still none.
  assert.equal(inFolder(folder, "honsha", script), '["1",null]');

  // So does a command of the profile, however many processes stand between.
  const command = `
    const { runInShell } = await import(${moduleOf("commands.ts")});
    const { readFileSync } = await import("node:fs");
    runInShell(process.cwd(), "echo \${${VARIABLE}:-unset}", "said.log");
    console.log(readFileSync("said.log", "utf8").trim());
  `;
  assert.equal(inFolder(temporaryFolder(), undefined, command), "unset");
  assert.equal(inFolder(temporaryFolder(), "1", command), "1");
  assert.equal(inFolder(temporaryFolder(), "honsha", command), "unset");

  // Git hands its environment on to the project's own hooks: what git gets is what the host says, too.
  const asked = `
    const { tryGit } = await import(${moduleOf("git.ts")});
    console.log(tryGit(process.cwd(), "-c", "alias.say=!echo \${${VARIABLE}:-unset}", "say").output);
  `;
  assert.equal(inFolder(folder, undefined, asked), "unset");
  assert.equal(inFolder(folder, "1", asked), "1");
  assert.equal(inFolder(folder, "honsha", asked), "unset");
});

test("no script but this file's own takes the module that starts programs: each starts them through it", () => {
  const takes = /(from|import\()\s*["'](node:)?child_process["']/;
  const others = scriptsOf(PLUGIN_ROOT).filter((file) => takes.test(readFileSync(join(PLUGIN_ROOT, file), "utf8")));
  assert.deepEqual(others, ["base/programs.ts"]);
});

test("nothing is kept of what was read once a program goes on beside the plugin", () => {
  const script = `
    const { reading, spawn } = await import(${moduleOf("programs.ts")});
    let asked = 0;
    const ask = () => reading("a question", () => ++asked);
    const before = [ask(), ask()];
    spawn(process.execPath, ["--version"], { stdio: "ignore" });
    console.log(JSON.stringify([before, ask(), ask()]));
  `;
  assert.equal(inFolder(temporaryFolder(), undefined, script), "[[1,1],2,3]");
});
