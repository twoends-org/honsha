// A copy of the kit with fixture standards, for running the hook commands end to end. The kit finds its
// standards next to its own code (src/lib/paths.ts), so the copy reads these fixtures and never the kit's
// real standards files.
import { cpSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { TestContext } from "node:test";
import { runSync, type RunResult } from "../../../src/lib/exec.ts";
import { KIT_ROOT, toPosix } from "../../../src/lib/paths.ts";
import { makeTempDir } from "../../helpers/repo.ts";

/** The host file the map names for the platform running the tests, whichever it is. */
export const HOST = "this-host";

/** As in the kit, each area, stack and host has its standards file below. */
export const AREA_MAP = {
  areas: {
    secrets: { sensitive: true, paths: [".env*"] },
    input: { sensitive: false, paths: ["**/api/**"] },
  },
  stacks: {
    typescript: { paths: ["*.ts"] },
    python: { paths: ["*.py"] },
  },
  hosts: { [process.platform]: HOST },
};

export const STANDARDS: Record<string, string> = {
  "core.md": "# Core\n\nCORE-BODY: never commit a secret.\n\n## Sources\n\n- https://example.org/core\n",
  "areas/secrets.md": "# Secrets\n\nSECRETS-BODY: rotate a leaked secret.\n\n## Sources\n\n- https://example.org/secrets\n",
  "areas/input.md": "# Input\n\nINPUT-BODY: treat external input as data.\n",
  "stacks/typescript.md": "# TypeScript\n\nTYPESCRIPT-BODY: strict types.\n",
  "stacks/python.md": "# Python\n\nPYTHON-BODY: not a stack of the test project.\n",
  [`hosts/${HOST}.md`]: "# Host\n\nHOST-BODY: quote paths.\n\n## Sources\n\n- https://example.org/host\n",
};

/** The honsha.json of the test projects. */
export const PROJECT = JSON.stringify({ stacks: ["typescript"], verify: { test: "node --version" } });

const COPIED = /^(cli\.ts|lib(\/.*)?|commands|commands\/(context|rules|monitor)(\.ts|\/.*)?|commands\/host(\/permissions\.ts)?)$/;

export interface Kit {
  root: string;
  /** The Claude Code user folder the hooks see (CLAUDE_CONFIG_DIR), where `context` writes the kit's rules. */
  claudeDir: string;
  /** Runs `honsha <command> [args]` from the copy, with the hook input as JSON on standard input. */
  hook(command: "context" | "rules" | "monitor", input: unknown, cwd: string, args?: string[]): RunResult;
}

export function makeKit(t: TestContext, standards: Record<string, string> = STANDARDS): Kit {
  const root = makeTempDir(t);
  const source = path.join(KIT_ROOT, "src");
  // Only the code these commands load: other sessions may be writing other commands right now.
  cpSync(source, path.join(root, "src"), {
    recursive: true,
    filter: (file) => file === source || COPIED.test(toPosix(path.relative(source, file))),
  });
  writeFileSync(path.join(root, "package.json"), '{ "type": "module" }\n');
  write(root, { "standards/areas.json": JSON.stringify(AREA_MAP) });
  write(root, Object.fromEntries(Object.entries(standards).map(([file, text]) => [`standards/${file}`, text])));
  const cli = path.join(root, "src", "cli.ts");
  const claudeDir = path.join(root, "claude");
  // The host folder and the download cache, which `context` prunes, inside the copy too.
  const env = { ...process.env, CLAUDE_CONFIG_DIR: claudeDir, LOCALAPPDATA: path.join(root, "local"), XDG_CACHE_HOME: path.join(root, "cache") };
  return {
    root,
    claudeDir,
    hook: (command, input, cwd, args = []) =>
      runSync(process.execPath, [cli, command, ...args], { cwd, env, input: JSON.stringify(input) }),
  };
}

function write(root: string, files: Record<string, string>): void {
  for (const [file, content] of Object.entries(files)) {
    const full = path.join(root, ...file.split("/"));
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, content, "utf8");
  }
}
