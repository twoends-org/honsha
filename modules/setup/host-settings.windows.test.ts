import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "../../base/programs.ts";
import { isolateGit, joinedProject } from "../../base/testing.ts";
import { shellRefusal } from "../guards/shell.ts";
import { hostWith, said } from "./host-settings-testing.ts";
import { applyLine, showSettings } from "./host-settings.ts";

isolateGit();

test("the line names Node.js and the plugin by their whole paths, as the shell of the system runs them, and the guard knows it", () => {
  const form = /^(& )?"([^"\\]+)" "([^"\\]+\/base\/start\.mjs)" cli host apply$/;
  const [, , node = "", script = ""] = form.exec(applyLine()) ?? [];
  assert.match(spawnSync(node, [script, "cli", "help"], { encoding: "utf8" }).stdout, /honsha host apply/);
  // A bare name would be looked for in the project's folder by cmd, which refuses a line that begins with `&`.
  assert.match(
    applyLine("win32", "C:\\Program Files\\nodejs\\node.exe"),
    /^& "C:\/Program Files\/nodejs\/node\.exe" "/,
  );
  assert.match(applyLine("linux", "/usr/bin/node"), /^"\/usr\/bin\/node" "/);
  for (const [line, powershell] of [
    [applyLine("win32", "C:\\Program Files\\nodejs\\node.exe"), true],
    [applyLine("linux", "/usr/bin/node"), false],
  ] as const)
    assert.match(
      shellRefusal({ line, branch: "x", defaultBranch: "main", powershell }) ?? "",
      /the person's alone/,
      line,
    );
});

test("the person is told of PowerShell on Windows alone, where the line is written for it", () => {
  const { lines } = said(showSettings, joinedProject(), hostWith({ history: "no" }).hostFor);
  const [asked = "", line = ""] = lines.slice(-2);
  assert.match(
    asked,
    process.platform === "win32"
      ? /, for a terminal of theirs with PowerShell, in /
      : /, for a terminal of theirs, in /,
  );
  assert.equal(line.startsWith('  & "'), process.platform === "win32");
});
