// Shared fixtures for the verify tests: a fake kit, a fake Io and a ready Context.
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { TestContext } from "node:test";
import type { RunOptions, RunResult } from "../../../src/lib/exec.ts";
import { kitPath } from "../../../src/lib/paths.ts";
import type { ProjectConfig } from "../../../src/lib/project.ts";
import type { Context, Io } from "../../../src/commands/verify/step.ts";
import { makeTempDir } from "../../helpers/repo.ts";

export const NOW = new Date("2026-12-02T12:00:00Z");
export const KIT_URL = "https://example.org/acme/honsha.git";

export interface Call {
  kind: "run" | "pnpm" | "dlx" | "shell" | "fetch";
  file: string;
  args: readonly string[];
  options: RunOptions | undefined;
}

export interface FakeIo extends Io {
  calls: Call[];
  output(): string;
}

export function result(code: number, stdout = "", stderr = ""): RunResult {
  return { code, stdout, stderr, timedOut: false };
}

/** Records every call; programs succeed silently and the network is unreachable unless a test says otherwise. */
export function fakeIo(overrides: Partial<Io> = {}): FakeIo {
  const calls: Call[] = [];
  let output = "";
  const io: FakeIo = {
    calls,
    output: () => output,
    run: async (file, args, options) => {
      calls.push({ kind: "run", file, args, options });
      return overrides.run ? await overrides.run(file, args, options) : result(0);
    },
    pnpm: async (args, options) => {
      calls.push({ kind: "pnpm", file: "pnpm", args, options });
      return overrides.pnpm ? await overrides.pnpm(args, options) : result(0);
    },
    dlx: async (args, options) => {
      calls.push({ kind: "dlx", file: "pnpm", args, options });
      return overrides.dlx ? await overrides.dlx(args, options) : result(0);
    },
    shell: async (commandLine, options) => {
      calls.push({ kind: "shell", file: commandLine, args: [], options });
      return overrides.shell ? await overrides.shell(commandLine, options) : result(0);
    },
    fetch: async (url, init) => {
      calls.push({ kind: "fetch", file: url, args: [], options: undefined });
      if (overrides.fetch) return await overrides.fetch(url, init);
      throw new Error("no network in tests");
    },
    now: overrides.now ?? (() => NOW),
    out: (text) => {
      output += text;
    },
  };
  return io;
}

/** Answers registry requests from a table of package name → version → publish time. */
export function registry(times: Record<string, Record<string, string>>): (url: string) => Promise<Response> {
  return (url) => {
    const name = decodeURIComponent(url.replace("https://registry.npmjs.org/", ""));
    const time = times[name];
    return Promise.resolve(time ? Response.json({ name, time }) : new Response("not found", { status: 404 }));
  };
}

export function daysAgo(days: number): string {
  return new Date(NOW.getTime() - days * 86_400_000).toISOString();
}

/** A pnpm v9 lockfile whose `packages:` section holds these `name@version` keys. */
export function lockfile(keys: string[]): string {
  const packages = keys.map((key) => `  '${key}':\n    resolution: {integrity: sha512-x}\n`).join("\n");
  const snapshots = keys.map((key) => `  '${key}': {}\n`).join("\n");
  return `lockfileVersion: '9.0'\n\nimporters:\n\n  .:\n    dependencies: {}\n\npackages:\n\n${packages}\nsnapshots:\n\n${snapshots}`;
}

export const PROJECT: ProjectConfig = { stacks: ["typescript"], verify: {}, areas: {}, sensitive: [] };

export const RULESET = {
  lint: { packages: ["linter@1.2.3", "linter-types@0.4.0"], bin: "linter", args: ["--config", "{config}", "{files}"], config: "lint.json" },
  required: [
    { file: "tsconfig.json", path: "compilerOptions.strict", equals: true },
    { file: "pnpm-workspace.yaml", path: "minimumReleaseAge", atLeast: 10080 },
  ],
};

/** A kit folder with the real area map, a TypeScript rule set, a short core and a plugin manifest. */
export function makeKitFiles(dir: string): void {
  const write = (file: string, content: string): void => {
    const full = path.join(dir, ...file.split("/"));
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, content, "utf8");
  };
  mkdirSync(path.join(dir, "standards"), { recursive: true });
  copyFileSync(kitPath("standards", "areas.json"), path.join(dir, "standards", "areas.json"));
  write("standards/core.md", "# Core rules\n\nA short core.\n\n## Sources\n\n- https://example.org/source\n");
  write("rulesets/typescript/ruleset.json", JSON.stringify(RULESET));
  write("rulesets/typescript/lint.json", "{}\n");
  write(".claude-plugin/plugin.json", JSON.stringify({ name: "honsha" }));
}

export function testContext(t: TestContext, root: string, base: string, overrides: Partial<Context> = {}): Context {
  const kitRoot = makeTempDir(t);
  makeKitFiles(kitRoot);
  return {
    root,
    base,
    ci: false,
    project: PROJECT,
    kitRoot,
    claudeDir: makeTempDir(t),
    cacheDir: makeTempDir(t),
    io: fakeIo(),
    ...overrides,
  };
}
