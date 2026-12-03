// The timers' shim (design §4, §12): a file whose path never changes, which runs the CLI of the installed plugin.
// The plugin's own folder changes with every update, so the shim looks it up each time it runs.
//
// It reads Claude Code's installed_plugins.json rather than `claude plugin list --json`: a timer may run without
// the user's PATH, and the shim must then still work. That file is Claude Code's own and may change shape, so
// `doctor` runs the shim every day.
import path from "node:path";

export function shimFile(hostDir: string): string {
  return path.join(hostDir, "bin", "honsha.mjs");
}

export const SHIM = `#!/usr/bin/env node
// Written by \`honsha host setup\`: do not edit. The operating system's timers run this file. It finds the honsha
// plugin installed at user scope and runs that plugin's CLI with the same arguments, with this Node.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const claudeDir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude");
let installs = [];
try {
  const { plugins } = JSON.parse(readFileSync(path.join(claudeDir, "plugins", "installed_plugins.json"), "utf8"));
  installs = Object.entries(plugins).filter(([id]) => id.startsWith("honsha@")).flatMap(([, list]) => list);
} catch {
  // No plugin file yet: reported below.
}
const plugin = installs.find((install) => install.scope === "user");
if (!plugin) {
  process.stderr.write("honsha shim: the honsha plugin is not installed at user scope\\n");
  process.exit(1);
}
const cli = path.join(plugin.installPath, "src", "cli.ts");
const result = spawnSync(process.execPath, [cli, ...process.argv.slice(2)], { stdio: "inherit", windowsHide: true });
process.exit(result.status ?? 70);
`;
